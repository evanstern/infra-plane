// Model providers and roles on the wire (spec 122, ADR-0110): which models the deployment calls,
// for which job, and whether data stays on the LAN. Configured by a file (IP_LLM_FILE, a realm
// section) and edited in the app; the app's records are layered over the file. A key is only ever
// named (an environment variable or a file path), never held: no field here can carry a key value.
import { z } from "zod";

/** The jobs a model does. An unset role falls back to `answer`; an unset `guard` falls back to `judge` (spec 173). */
export const MODEL_ROLES = ["answer", "judge", "tools", "draft", "guard"] as const;
export const modelRoleNameSchema = z.enum(MODEL_ROLES);
export type ModelRoleName = z.infer<typeof modelRoleNameSchema>;

/** `openai-compatible` speaks Chat Completions (Ollama, llama.cpp, vLLM, ...); `fake` is the demo's. */
export const MODEL_ADAPTERS = ["openai-compatible", "fake"] as const;
export const modelAdapterSchema = z.enum(MODEL_ADAPTERS);
export type ModelAdapter = z.infer<typeof modelAdapterSchema>;

/** `auto` probes the model once; `on` and `off` are the operator's word. */
export const TOOL_CALLING_MODES = ["auto", "on", "off"] as const;
export const toolCallingModeSchema = z.enum(TOOL_CALLING_MODES);
export type ToolCallingMode = z.infer<typeof toolCallingModeSchema>;

export const MODEL_PROVIDER_NAME_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
export const modelProviderNameSchema = z
  .string()
  .regex(
    MODEL_PROVIDER_NAME_PATTERN,
    "must be 1 to 40 characters: lower case letters, digits and hyphens, starting with a letter",
  );

export const MODEL_KEY_ENV_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const modelNameSchema = z.string().min(1, "must not be empty").max(200);
const urlSchema = z
  .string()
  .min(1, "must not be empty")
  .max(2048)
  .refine((s) => {
    try {
      const u = new URL(s);
      return (
        (u.protocol === "http:" || u.protocol === "https:") &&
        u.username === "" &&
        u.password === ""
      );
    } catch {
      return false;
    }
  }, "must be an http(s) URL without credentials, for example http://127.0.0.1:11434/v1")
  .refine(
    (s) => !/\/chat\/completions\/?$/.test(s),
    "must be the API base (for example http://127.0.0.1:11434/v1); the adapter appends /chat/completions",
  );

/** The fields of one provider, as the file and the app write them. */
/** The name of the environment variable that holds the API key. */
const keyEnvSchema = z
  .string()
  .regex(MODEL_KEY_ENV_PATTERN, "must look like an environment variable name")
  .max(128)
  .optional();
/** The path of a file that holds the API key (one line). */
const keyFileSchema = z.string().min(1).max(1024).optional();
const timeoutSchema = z.number().int().min(1000).max(600_000).optional();

export const modelProviderFieldsSchema = z
  .object({
    adapter: modelAdapterSchema.default("openai-compatible"),
    url: urlSchema,
    keyEnv: keyEnvSchema,
    keyFile: keyFileSchema,
    toolCalling: toolCallingModeSchema.default("auto"),
    timeoutMs: timeoutSchema,
  })
  .strict()
  .refine((p) => !(p.keyEnv !== undefined && p.keyFile !== undefined), {
    message: "name the key by keyEnv or keyFile, not both",
    path: ["keyFile"],
  });
export type ModelProviderFields = z.infer<typeof modelProviderFieldsSchema>;

export const modelRoleSettingSchema = z
  .object({ provider: modelProviderNameSchema, model: modelNameSchema })
  .strict();
export type ModelRoleSetting = z.infer<typeof modelRoleSettingSchema>;

export const DEFAULT_JUDGE_MIN_AGREEMENT = 0.9;
const agreementSchema = z.number().min(0).max(1);

/** The contents of IP_LLM_FILE (YAML or JSON). */
export const modelsFileSchema = z
  .object({
    providers: z.record(modelProviderNameSchema, modelProviderFieldsSchema).default({}),
    roles: z
      .object({
        answer: modelRoleSettingSchema.optional(),
        judge: modelRoleSettingSchema.optional(),
        tools: modelRoleSettingSchema.optional(),
        draft: modelRoleSettingSchema.optional(),
      })
      .strict()
      .default({}),
    localOnly: z.boolean().default(false),
    judgeMinAgreement: agreementSchema.optional(),
  })
  .strict();
export type ModelsFile = z.infer<typeof modelsFileSchema>;

// ---- Writes ----

/** `PUT /api/models/providers/:name`: the whole provider, and the version the editor saw. */
export const modelProviderPutRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1).nullable(),
    adapter: modelAdapterSchema.optional(),
    url: urlSchema,
    keyEnv: keyEnvSchema,
    keyFile: keyFileSchema,
    toolCalling: toolCallingModeSchema.optional(),
    timeoutMs: timeoutSchema,
  })
  .strict();
export type ModelProviderPutRequest = z.infer<typeof modelProviderPutRequestSchema>;

export const modelVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type ModelVersionRequest = z.infer<typeof modelVersionRequestSchema>;

/** `PUT /api/models/roles/:role`: a provider and model, or null to drop the app's choice. */
export const modelRolePutRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1).nullable().optional(),
    value: modelRoleSettingSchema.nullable(),
  })
  .strict();
export type ModelRolePutRequest = z.infer<typeof modelRolePutRequestSchema>;

/** `PUT /api/models/local-only`. */
export const modelLocalOnlyRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1).nullable().optional(),
    localOnly: z.boolean(),
  })
  .strict();
export type ModelLocalOnlyRequest = z.infer<typeof modelLocalOnlyRequestSchema>;

// ---- Views ----

export const MODEL_SOURCES = ["file", "app"] as const;
export const modelSourceSchema = z.enum(MODEL_SOURCES);
export type ModelSource = z.infer<typeof modelSourceSchema>;

export const modelKeyRefSchema = z
  .object({ kind: z.enum(["env", "file"]), name: z.string().min(1) })
  .strict();

/** `ok`: answered a tool call. `no-tools`: answered without one. `error`: no usable reply. */
export const MODEL_PROBE_STATES = ["ok", "no-tools", "error", "unchecked"] as const;
export const modelProbeStateSchema = z.enum(MODEL_PROBE_STATES);
export type ModelProbeState = z.infer<typeof modelProbeStateSchema>;

export const modelProbeViewSchema = z
  .object({
    state: modelProbeStateSchema,
    at: z.string().nullable(),
    detail: z.string().nullable(),
  })
  .strict();
export type ModelProbeView = z.infer<typeof modelProbeViewSchema>;

export const modelProviderViewSchema = z
  .object({
    name: modelProviderNameSchema,
    source: modelSourceSchema,
    /** True when an app record overrides a file entry of the same name. */
    overridden: z.boolean(),
    /** The app record's version; null when the app holds none. */
    version: z.number().int().min(1).nullable(),
    adapter: modelAdapterSchema,
    url: z.string(),
    key: modelKeyRefSchema.nullable(),
    /** Null when no key is named; else whether the variable or file can be read now. */
    keyAvailable: z.boolean().nullable(),
    toolCalling: toolCallingModeSchema,
    timeoutMs: z.number().int().nullable(),
    /** True when the URL points to a private address (spec 122 D3). */
    local: z.boolean(),
    /** The address the check saw, or why the host is not local. */
    addressNote: z.string(),
    /** The fields the app record sets; empty when there is none. */
    overrides: modelProviderFieldsSchema.or(z.object({}).strict()),
    /** The last "Test" result (a short completion); null until one ran. */
    lastTest: z
      .object({ ok: z.boolean(), at: z.string(), detail: z.string().nullable() })
      .strict()
      .nullable(),
  })
  .strict();
export type ModelProviderView = z.infer<typeof modelProviderViewSchema>;

/**
 * One rate of the judge check (spec 176 D2) with its 95% Wilson interval. `total` counts every case
 * of the label, `hits` the ones the judge got right, and `parse` the ones it gave no usable verdict
 * for (counted apart, and also missing from `hits`). `rate` and the bounds are null with no case.
 */
export const judgeRateSchema = z
  .object({
    hits: z.number().int().min(0),
    total: z.number().int().min(0),
    parse: z.number().int().min(0),
    rate: z.number().min(0).max(1).nullable(),
    low: z.number().min(0).max(1).nullable(),
    high: z.number().min(0).max(1).nullable(),
  })
  .strict();
export type JudgeRate = z.infer<typeof judgeRateSchema>;

/** Which bar a judge check missed: a rate, or `agreement` for a result from before spec 176. */
export const judgeBarNameSchema = z.enum(["tpr", "tnr", "agreement"]);
export type JudgeBarName = z.infer<typeof judgeBarNameSchema>;

export const modelJudgeCheckViewSchema = z
  .object({
    /** The blended share right; the whole story for a result from before spec 176 (`legacy`). */
    agreement: z.number().min(0).max(1),
    correct: z.number().int().min(0),
    total: z.number().int().min(0),
    /** Cases the judge gave no usable verdict for (the `parse` failures, both labels). */
    unparsed: z.number().int().min(0),
    /**
     * Spec 176 D2. TPR: unsupported cases judged unsupported over unsupported cases (catching bad
     * citations is the positive class). TNR: supported judged supported over supported cases.
     * Null for a legacy result.
     */
    tpr: judgeRateSchema.nullable(),
    tnr: judgeRateSchema.nullable(),
    /** True for a result stored before spec 176: agreement only, always stale. */
    legacy: z.boolean(),
    at: z.string(),
    provider: z.string(),
    model: z.string(),
    /** True when a role change came after this result, or the result is legacy. */
    stale: z.boolean(),
    belowBar: z.boolean(),
    /** The bars missed, in the order tpr, tnr; `agreement` for a legacy result. */
    below: z.array(judgeBarNameSchema),
  })
  .strict();
export type ModelJudgeCheckView = z.infer<typeof modelJudgeCheckViewSchema>;

export const modelRoleViewSchema = z
  .object({
    role: modelRoleNameSchema,
    /** Null when the role, and `answer`, are unset. */
    provider: z.string().nullable(),
    model: z.string().nullable(),
    source: modelSourceSchema.nullable(),
    /** The app record's version; null when the app holds none. */
    version: z.number().int().min(1).nullable(),
    /** True when the role is unset and takes the answer role's provider and model. */
    fallback: z.boolean(),
    /** False when the named provider is not configured. */
    resolved: z.boolean(),
    toolCalling: z.enum(["available", "unavailable", "unchecked"]).nullable(),
    probe: modelProbeViewSchema.nullable(),
    /** What the file sets for this role, shown when an app record overrides it. */
    fileValue: modelRoleSettingSchema.nullable(),
  })
  .strict();
export type ModelRoleView = z.infer<typeof modelRoleViewSchema>;

/** One configured integration and whether its endpoint is on the LAN (spec 122 D3). */
export const modelOffLanItemSchema = z
  .object({
    name: z.string(),
    kind: z.enum(["model", "integration"]),
    /** Scheme, host and port only. */
    endpoint: z.string(),
    local: z.boolean(),
    note: z.string(),
    /** What the integration sends. */
    sends: z.string(),
  })
  .strict();
export type ModelOffLanItem = z.infer<typeof modelOffLanItemSchema>;

export const modelListSchema = z
  .object({
    /** True when a file holds the baseline; false for the old variables or the demo. */
    fromFile: z.boolean(),
    /** True when the app cannot change anything (the demo's fakes stay editable; this is for tests). */
    readOnly: z.boolean(),
    localOnly: z
      .object({
        value: z.boolean(),
        source: z.enum(["file", "app", "default"]),
        version: z.number().int().min(1).nullable(),
      })
      .strict(),
    providers: z.array(modelProviderViewSchema),
    roles: z.array(modelRoleViewSchema),
    judge: z
      .object({
        /** The fallback for both bars (IP_JUDGE_MIN_AGREEMENT); see `minTpr` and `minTnr`. */
        minAgreement: agreementSchema,
        minTpr: agreementSchema,
        minTnr: agreementSchema,
        check: modelJudgeCheckViewSchema.nullable(),
      })
      .strict(),
    offLan: z.array(modelOffLanItemSchema),
  })
  .strict();
export type ModelList = z.infer<typeof modelListSchema>;

export const modelProviderResetResultSchema = z
  .object({
    name: modelProviderNameSchema,
    removed: modelProviderFieldsSchema.or(z.object({}).strict()),
  })
  .strict();
export type ModelProviderResetResult = z.infer<typeof modelProviderResetResultSchema>;

/** The result of `POST /api/models/providers/:name/test`: one short completion, not stored. */
export const modelTestResultSchema = z
  .object({
    name: modelProviderNameSchema,
    model: z.string().nullable(),
    ok: z.boolean(),
    detail: z.string().nullable(),
    at: z.string(),
  })
  .strict();
export type ModelTestResult = z.infer<typeof modelTestResultSchema>;

/** GET /api/models/judge-check: the latest check (or none) and the bar it is held to. */
export const modelJudgeCheckResponseSchema = z.object({
  check: modelJudgeCheckViewSchema.nullable(),
  minAgreement: z.number(),
  minTpr: z.number(),
  minTnr: z.number(),
});
export type ModelJudgeCheckResponse = z.infer<typeof modelJudgeCheckResponseSchema>;

/** Responses whose body the web does not read (deletes and the local-only switch). */
export const modelIgnoredResponseSchema = z.unknown();
