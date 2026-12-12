// Provision a VM through IaC (spec 076): the provisioning profile of the IaC file, the form values,
// the rendered proposal, the saved-plan summary, the `iac` plan target and fingerprint, and the
// stored records. Names and counts only: no field here holds a credential. A secret a cloud-init
// template needs is a reference (`{{secret:NAME}}` style names are not rendered by infra-plane; the
// operator's template names where the value lives), never a value.
import { z } from "zod";
import { IAC_ERROR_WORDS } from "./iac-findings.js";

// ---- profile (IaC file `profiles[]`) --------------------------------------------------------

export const PROVISIONING_FORMATS = ["hcl", "json", "yaml"] as const;
export const provisioningFormatSchema = z.enum(PROVISIONING_FORMATS);
export type ProvisioningFormat = z.infer<typeof provisioningFormatSchema>;

export const PROVISIONING_FIELD_TYPES = ["string", "int", "enum", "bool", "list"] as const;
export const provisioningFieldTypeSchema = z.enum(PROVISIONING_FIELD_TYPES);
export type ProvisioningFieldType = z.infer<typeof provisioningFieldTypeSchema>;

/** Where an `enum` field's options come from: a static list, or the hypervisor port. */
export const ENUM_SOURCES = [
  "static",
  "hv:nodes",
  "hv:templates",
  "hv:storages",
  "hv:bridges",
] as const;
export const enumSourceSchema = z.enum(ENUM_SOURCES);
export type EnumSource = z.infer<typeof enumSourceSchema>;

/** A field name is also the placeholder name in the template: `{{name}}`. */
export const FIELD_NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;
/** A profile id: lower-case letters, digits and dashes. */
export const PROFILE_ID_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;
/** A VM name as the new file and the hypervisor take it: a DNS label. */
export const VM_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** The longest string value, list item count and text a field may hold. */
export const FIELD_VALUE_MAX = 1024;
export const FIELD_LIST_MAX = 64;

const fieldValueSchema = z.union([
  z.string().max(FIELD_VALUE_MAX),
  z.number().finite(),
  z.boolean(),
  z.array(z.string().max(FIELD_VALUE_MAX)).max(FIELD_LIST_MAX),
]);
export type FieldValue = z.infer<typeof fieldValueSchema>;

export const provisioningFieldSchema = z
  .object({
    name: z.string().regex(FIELD_NAME_RE, "a field name is a lower-case word with digits and _"),
    type: provisioningFieldTypeSchema,
    label: z.string().min(1).max(80).optional(),
    help: z.string().max(400).default(""),
    required: z.boolean().default(true),
    default: fieldValueSchema.optional(),
    /** `int`: smallest value. `string`: shortest length. `list`: fewest items. */
    min: z.number().finite().optional(),
    /** `int`: largest value. `string`: longest length. `list`: most items. */
    max: z.number().finite().optional(),
    /** `string` only: a regular expression the whole value must match. */
    pattern: z.string().min(1).max(200).optional(),
    /** `enum` only. */
    enum: z
      .object({
        source: enumSourceSchema,
        values: z.array(z.string().min(1).max(200)).default([]),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    if (f.type === "enum") {
      if (!f.enum) {
        ctx.addIssue({ code: "custom", path: ["enum"], message: "an enum field names its enum" });
      } else if (f.enum.source === "static" && f.enum.values.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["enum", "values"],
          message: "a static enum lists its values",
        });
      }
    } else if (f.enum) {
      ctx.addIssue({ code: "custom", path: ["enum"], message: "enum is only for enum fields" });
    }
    if (f.pattern !== undefined) {
      if (f.type !== "string") {
        ctx.addIssue({
          code: "custom",
          path: ["pattern"],
          message: "pattern is only for string fields",
        });
      } else {
        try {
          new RegExp(`^(?:${f.pattern})$`);
        } catch {
          ctx.addIssue({ code: "custom", path: ["pattern"], message: "pattern is not valid" });
        }
      }
    }
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) {
      ctx.addIssue({ code: "custom", path: ["min"], message: "min is above max" });
    }
  });
export type ProvisioningField = z.infer<typeof provisioningFieldSchema>;

const relativePath = z
  .string()
  .min(1)
  .max(300)
  .refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), {
    message: "a repository path is relative and has no ..",
  });

export const provisioningProfileSchema = z
  .object({
    id: z.string().regex(PROFILE_ID_RE, "a profile id is lower-case letters, digits and dashes"),
    label: z.string().min(1).max(80),
    /** A spec 073 IaC workspace id. */
    workspace: z.string().min(1),
    /** The forge repository, `owner/name`. */
    repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/, "the repository is owner/name"),
    base: z.string().min(1).default("main"),
    /**
     * Where the workspace's root sits inside the repository ("" is the repository root). The new
     * file lands at `<workspacePath>/<path>` in the pull request, and `<path>` in the plan's copy.
     */
    workspacePath: z
      .string()
      .max(300)
      .refine((p) => !p.startsWith("/") && !p.split("/").includes(".."), {
        message: "a repository path is relative and has no ..",
      })
      .default(""),
    /** The new file's path, with `{name}`; relative to the workspace root. */
    path: relativePath.refine((p) => p.includes("{name}"), { message: "path holds {name}" }),
    /** The template file's path in the repository, with `{{field}}` placeholders. */
    template: relativePath,
    format: provisioningFormatSchema.default("hcl"),
    /** An optional cloud-init template, rendered the same way and shown read only. */
    cloudInit: relativePath.optional(),
    fields: z.array(provisioningFieldSchema).min(1),
  })
  .strict()
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    for (const [i, f] of p.fields.entries()) {
      if (seen.has(f.name)) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "name"],
          message: `field ${f.name} is listed twice`,
        });
      }
      seen.add(f.name);
    }
    const name = p.fields.find((f) => f.name === "name");
    if (!name || name.type !== "string") {
      ctx.addIssue({
        code: "custom",
        path: ["fields"],
        message: "a profile has a string field named name: the VM's name",
      });
    }
  });
export type ProvisioningProfile = z.infer<typeof provisioningProfileSchema>;

/** The `profiles[]` list of the IaC file: ids are unique. */
export const provisioningProfilesSchema = z
  .array(provisioningProfileSchema)
  .superRefine((l, ctx) => {
    const seen = new Set<string>();
    for (const [i, p] of l.entries()) {
      if (seen.has(p.id)) {
        ctx.addIssue({
          code: "custom",
          path: [i, "id"],
          message: `profile ${p.id} is listed twice`,
        });
      }
      seen.add(p.id);
    }
  });

/** The `{{field}}` placeholders of a template text, in order of first appearance. */
export const templatePlaceholders = (text: string): string[] => {
  const out: string[] = [];
  for (const m of text.matchAll(/\{\{\s*([A-Za-z0-9_.:-]+)\s*\}\}/g)) {
    const n = m[1];
    if (n !== undefined && !out.includes(n)) out.push(n);
  }
  return out;
};

// ---- plan summaries -------------------------------------------------------------------------

/** What a plan says it will do to one resource. */
export const IAC_CHANGE_ACTIONS = [
  "create",
  "update",
  "delete",
  "replace",
  "read",
  "no-op",
] as const;
export const iacChangeActionSchema = z.enum(IAC_CHANGE_ACTIONS);
export type IacChangeAction = z.infer<typeof iacChangeActionSchema>;

/** One planned change: an address and an action. Never an attribute value. */
export const iacPlanChangeSchema = z.object({
  addr: z.string(),
  action: iacChangeActionSchema,
});
export type IacPlanChange = z.infer<typeof iacPlanChangeSchema>;

export const iacPlanCountsSchema = z.object({
  add: z.number().int().nonnegative(),
  change: z.number().int().nonnegative(),
  destroy: z.number().int().nonnegative(),
  replace: z.number().int().nonnegative(),
});
export type IacPlanCounts = z.infer<typeof iacPlanCountsSchema>;

/** A plan in short: counts, the changed addresses with actions, and whether it is risky. */
export const iacPlanSummarySchema = z.object({
  counts: iacPlanCountsSchema,
  changes: z.array(iacPlanChangeSchema),
  /** Something is destroyed or replaced: apply needs a typed reason. */
  risky: z.boolean(),
});
export type IacPlanSummary = z.infer<typeof iacPlanSummarySchema>;

/** Why a plan or an apply could not finish: the drift check's words, plus two for a tool run. */
export const IAC_RUN_ERROR_WORDS = [...IAC_ERROR_WORDS, "locked", "stale"] as const;
export const iacRunErrorWordSchema = z.enum(IAC_RUN_ERROR_WORDS);
export type IacRunErrorWord = z.infer<typeof iacRunErrorWordSchema>;

/** Counts and the risky flag for a list of planned changes (one place, so adapters agree). */
export const summarizeIacChanges = (changes: readonly IacPlanChange[]): IacPlanSummary => {
  const n = (a: IacChangeAction): number => changes.filter((c) => c.action === a).length;
  const counts = {
    add: n("create"),
    change: n("update"),
    destroy: n("delete"),
    replace: n("replace"),
  };
  return {
    counts,
    changes: changes
      .filter((c) => c.action !== "no-op" && c.action !== "read")
      .map((c) => ({ ...c })),
    risky: counts.destroy > 0 || counts.replace > 0,
  };
};

/** The shortest text of a plan summary: "1 to add, 0 to change, 0 to destroy". */
export const describeIacCounts = (c: IacPlanCounts): string =>
  `${c.add} to add, ${c.change} to change, ${c.destroy} to destroy` +
  (c.replace > 0 ? `, ${c.replace} to replace` : "");

/** Changes beyond creating new resources: what a proposal would touch outside its new file. */
export const outsideChanges = (s: IacPlanSummary): IacPlanChange[] =>
  s.changes.filter((c) => c.action === "update" || c.action === "delete" || c.action === "replace");

/**
 * The text of an `iac-plan` preview: one change per line, tab-separated: `<action>\t<address>`.
 * Counts are the lines of each action; a line that is not a change is ignored.
 */
export const parseIacPlanTable = (text: string): IacPlanChange[] => {
  const out: IacPlanChange[] = [];
  for (const line of text.split("\n")) {
    const [action, addr = ""] = line.split("\t");
    const parsed = iacChangeActionSchema.safeParse(action);
    if (parsed.success && addr !== "") out.push({ action: parsed.data, addr });
  }
  return out;
};
export const formatIacPlanTable = (changes: readonly IacPlanChange[]): string =>
  changes.map((c) => `${c.action}\t${c.addr}`).join("\n");

// ---- the `iac` plan target and fingerprint ---------------------------------------------------

export const IAC_PLAN_ACTIONS = ["iac.apply"] as const;
export const isIacPlanAction = (action: string): boolean =>
  (IAC_PLAN_ACTIONS as readonly string[]).includes(action);

/** The target of `iac.apply`: one workspace at a repository revision, for a proposal when known. */
export const iacPlanTargetSchema = z.object({
  kind: z.literal("iac"),
  workspace: z.string(),
  revision: z.string(),
  proposalId: z.string().nullable().optional(),
  /** The workspace id, so readers that show a name need no special case. */
  name: z.string(),
  vmid: z.null(),
});
export type IacPlanTarget = z.infer<typeof iacPlanTargetSchema>;

/** Saved plan hash plus revision, and the per-target counter. Drift on any refuses apply. */
export const iacFingerprintSchema = z.object({
  workspace: z.string(),
  revision: z.string(),
  planHash: z.string(),
  targetCounter: z.number(),
});
export type IacFingerprint = z.infer<typeof iacFingerprintSchema>;

// ---- the form, the preview and the proposal -------------------------------------------------

/** One field of a profile as the form shows it, with its options resolved. */
export const provisioningFieldViewSchema = z.object({
  field: provisioningFieldSchema,
  /** The values an `enum` field offers; null for a field with no options. */
  options: z.array(z.string()).nullable(),
});
export type ProvisioningFieldView = z.infer<typeof provisioningFieldViewSchema>;

export const provisioningProfileViewSchema = z.object({
  id: z.string(),
  label: z.string(),
  workspace: z.string(),
  repo: z.string(),
  base: z.string(),
  path: z.string(),
  format: provisioningFormatSchema,
  hasCloudInit: z.boolean(),
  fields: z.array(provisioningFieldViewSchema),
  /** False when the template is missing on the base branch or the runner cannot plan. */
  available: z.boolean(),
  unavailableReason: z.string().nullable(),
});
export type ProvisioningProfileView = z.infer<typeof provisioningProfileViewSchema>;

export const provisioningProfilesResponseSchema = z.object({
  profiles: z.array(provisioningProfileViewSchema),
});
export type ProvisioningProfilesResponse = z.infer<typeof provisioningProfilesResponseSchema>;

/** POST /api/provisioning/preview and the `vm_preview` / `vm_propose` tools. */
export const vmPreviewRequestSchema = z.object({
  profile: z.string().min(1),
  values: z.record(z.string(), z.unknown()),
});
export type VmPreviewRequest = z.infer<typeof vmPreviewRequestSchema>;

export const renderedFileSchema = z.object({
  path: z.string(),
  content: z.string(),
  sha256: z.string(),
});
export type RenderedFile = z.infer<typeof renderedFileSchema>;

/** The speculative plan of a preview: its summary, or the one word that says why it failed. */
export const speculativePlanSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("planned"), summary: iacPlanSummarySchema }),
  z.object({ state: z.literal("failed"), errorWord: iacRunErrorWordSchema }),
]);
export type SpeculativePlan = z.infer<typeof speculativePlanSchema>;

export const vmPreviewSchema = z.object({
  profile: z.string(),
  name: z.string(),
  file: renderedFileSchema,
  /** Rendered read only; a secret appears as the template's reference, never a value. */
  cloudInit: renderedFileSchema.nullable(),
  speculative: speculativePlanSchema,
  /** Changes outside the new file (update, delete, replace): amber, and opening needs a reason. */
  outside: z.array(iacPlanChangeSchema),
});
export type VmPreview = z.infer<typeof vmPreviewSchema>;

export const VM_PROPOSAL_STATES = ["open", "merged", "closed", "provisioned", "failed"] as const;
export const vmProposalStateSchema = z.enum(VM_PROPOSAL_STATES);
export type VmProposalState = z.infer<typeof vmProposalStateSchema>;

export const vmProposalPrSchema = z.object({
  repo: z.string(),
  number: z.number().int(),
  url: z.string(),
  state: z.enum(["open", "merged", "closed", "unknown"]),
  mergeCommit: z.string().nullable(),
});
export type VmProposalPr = z.infer<typeof vmProposalPrSchema>;

export const vmProposalSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  profile: z.string(),
  name: z.string(),
  /** The non-secret field values as entered. */
  values: z.record(z.string(), fieldValueSchema),
  file: z.object({ path: z.string(), sha256: z.string() }),
  pr: vmProposalPrSchema,
  speculative: iacPlanSummarySchema,
  state: vmProposalStateSchema,
  applyPlanId: z.string().nullable(),
  createdBy: z.string(),
});
export type VmProposalView = z.infer<typeof vmProposalSchema>;

export const vmProposalsResponseSchema = z.object({ proposals: z.array(vmProposalSchema) });
export type VmProposalsResponse = z.infer<typeof vmProposalsResponseSchema>;

export const IAC_APPLY_OUTCOMES = ["applied", "failed", "stale"] as const;
export const iacApplyOutcomeSchema = z.enum(IAC_APPLY_OUTCOMES);
export type IacApplyOutcome = z.infer<typeof iacApplyOutcomeSchema>;

export const iacApplySchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  workspace: z.string(),
  revision: z.string(),
  planHash: z.string(),
  planId: z.string(),
  outcome: iacApplyOutcomeSchema,
  counts: iacPlanCountsSchema,
  addresses: z.array(iacPlanChangeSchema),
  errorWord: iacRunErrorWordSchema.nullable(),
  durationMs: z.number().int().nonnegative(),
  proposalId: z.string().nullable(),
});
export type IacApplyView = z.infer<typeof iacApplySchema>;

/** A hypervisor VM template, for the form's picker and the node page (spec 076 C7). */
export const hvTemplateViewSchema = z.object({
  node: z.string(),
  vmid: z.number().int(),
  name: z.string(),
  /** VM ids cloned from it when the hypervisor says; null when unknown (a full clone has none). */
  clones: z.array(z.number().int()).nullable(),
});
export type HvTemplateView = z.infer<typeof hvTemplateViewSchema>;

/** GET /api/hypervisor/templates: `supported` is false when the hypervisor cannot list templates. */
export const hvTemplatesResponseSchema = z.object({
  supported: z.boolean(),
  templates: z.array(hvTemplateViewSchema),
});
export type HvTemplatesResponse = z.infer<typeof hvTemplatesResponseSchema>;
