// The model service (spec 122, ADR-0110, ADR-0043): which provider and model each role uses. It
// layers the app's `model-config` records over a baseline (the IP_LLM_FILE file, or the old
// IP_LLM_* variables as one provider named `default`), rebuilds the effective set after every
// write with no restart, enforces local-only mode, probes tool calling, and keeps the judge check.
//
// A key is only ever named (a variable or a file). The service never reads one: adapters are
// built by an injected factory, and `keyAvailable` comes from an injected reader that answers
// yes or no. No view, error or audit entry built here holds a key. The store has no delete, so a
// removal writes a tombstone.
import { AsyncLocalStorage } from "node:async_hooks";
import {
  type JudgeBarName,
  type JudgeRate,
  MODEL_PROVIDER_NAME_PATTERN,
  MODEL_ROLES,
  type ModelJudgeCheckView,
  type ModelList,
  type ModelOffLanItem,
  type ModelProbeView,
  type ModelProviderFields,
  type ModelProviderView,
  type ModelRoleName,
  type ModelRoleSetting,
  type ModelRoleView,
  type ModelSource,
  type ModelTestResult,
  modelProviderFieldsSchema,
  modelRoleSettingSchema,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { isPortError } from "../../ports/errors.js";
import {
  type LlmProviderPort,
  type LlmPurpose,
  NotLocalAddressError,
} from "../../ports/llm-provider.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import { classifyUrl, type HostResolver } from "./address.js";
import type { JudgeCalibrationCase } from "./judge-calibration.js";
import { measureJudge, rateOfTally } from "./judge-check.js";
import { createLlmRouter, type LlmRouter, type ModelDirectory } from "./router.js";

/** The configuration under the app's records: the file, or the old variables as `default`. */
export interface ModelsBaseline {
  readonly providers: Readonly<Record<string, ModelProviderFields>>;
  readonly roles: { readonly [R in ModelRoleName]?: ModelRoleSetting | undefined };
  readonly localOnly: boolean;
  /** True for IP_LLM_FILE; false for the old variables or the demo's built-in provider. */
  readonly fromFile: boolean;
}

/** An integration other than a model provider that may send data off the LAN (spec 122 D3). */
export interface OffLanSource {
  readonly name: string;
  readonly url: string;
  readonly sends: string;
}

export interface EffectiveProvider {
  readonly name: string;
  readonly source: ModelSource;
  readonly overridden: boolean;
  readonly version: number | null;
  readonly fields: ModelProviderFields;
}

export interface ModelServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly baseline: ModelsBaseline;
  /**
   * The old single bar (IP_JUDGE_MIN_AGREEMENT, else the file's `judgeMinAgreement`): the fallback
   * for both rate bars, and the bar a stored result from before spec 176 is held to.
   */
  readonly judgeMinAgreement: number;
  /** The least TPR (catching unsupported claims) before Settings warns; default `judgeMinAgreement`. */
  readonly judgeMinTpr?: number;
  /** The least TNR (accepting supported claims) before Settings warns; default `judgeMinAgreement`. */
  readonly judgeMinTnr?: number;
  /**
   * The calibration cases the judge check runs over (spec 176 D1), read by the server from
   * `evals/judge/calibration.json` and validated with `parseJudgeCalibration`. Absent: the judge
   * check cannot run.
   */
  readonly judgeCases?: readonly JudgeCalibrationCase[];
  /** DNS, injected. Rejecting or an empty list means "not local". */
  readonly resolveHost: HostResolver;
  /** Builds the adapter of one effective provider; null when its adapter is not available. */
  readonly createAdapter: (p: EffectiveProvider) => LlmProviderPort | null;
  /** Answers whether a named key can be read now. Never returns the key. */
  readonly keyAvailable?: (ref: { kind: "env" | "file"; name: string }) => boolean;
  /** The other integrations' endpoints for the off-LAN report. */
  readonly integrations?: () => readonly OffLanSource[];
  /** How long one probe or test may take. Default 15 000 ms. */
  readonly probeTimeoutMs?: number;
  /** Time the judge check may take. Default 120 000 ms. */
  readonly judgeCheckTimeoutMs?: number;
}

export interface ModelService {
  /** The router the rest of the app calls; it reads the effective set at each call. */
  readonly llm: LlmRouter;
  readonly fromFile: boolean;
  readonly judgeMinAgreement: number;
  readonly judgeMinTpr: number;
  readonly judgeMinTnr: number;
  /** Reads the records and rebuilds the effective set. Call once at start. */
  load(): Promise<void>;
  list(): Promise<ModelList>;
  /** Operator only. `expectedVersion` null creates; a number must match the stored version. */
  setProvider(
    actor: Actor,
    name: string,
    fields: unknown,
    expectedVersion: number | null,
  ): Promise<{ provider: ModelProviderView; previous: ModelProviderFields | null }>;
  removeProvider(
    actor: Actor,
    name: string,
    expectedVersion?: number | null,
  ): Promise<{ name: string; removed: ModelProviderFields }>;
  /** `value` null drops the app's choice for the role. */
  setRole(
    actor: Actor,
    role: ModelRoleName,
    value: ModelRoleSetting | null,
    expectedVersion?: number | null,
  ): Promise<{ role: ModelRoleView; previous: ModelRoleSetting | null }>;
  setLocalOnly(
    actor: Actor,
    value: boolean,
    expectedVersion?: number | null,
  ): Promise<{ localOnly: boolean; previous: boolean | null }>;
  /** One short completion on a provider, with the model named or the one a role uses. */
  test(actor: Actor, name: string, model?: string): Promise<ModelTestResult>;
  /** Runs the judge role over the calibration cases and stores the result. Operator only. */
  runJudgeCheck(actor: Actor): Promise<ModelJudgeCheckView>;
  judgeCheck(): Promise<ModelJudgeCheckView | null>;
  /** Re-runs the tool-calling probes of every `auto` provider and model in use. */
  refreshProbes(): Promise<void>;
  /**
   * Runs `fn` with one role answered by another model (spec 176 D4): every model call made inside
   * `fn`, and inside the work `fn` starts, resolves that role to `setting`. The role's own
   * setting, and every other role, are untouched, and other callers never see the override. The
   * local-only rule still applies. Throws `models.not_found` for a provider that is not set up.
   */
  withRoleOverride<T>(
    role: ModelRoleName,
    setting: ModelRoleSetting,
    fn: () => Promise<T>,
  ): Promise<T>;
  /** The provider and model each role uses now, for a comparison to start from. Never a key. */
  configuredModels(): Promise<{
    readonly roles: ReadonlyArray<{
      readonly role: ModelRoleName;
      readonly provider: string;
      readonly model: string;
    }>;
    readonly providers: readonly string[];
  }>;
  /** Whether the tools role can take part in a tool phase right now. */
  toolsAvailable(): boolean;
  /** Start-up problems: local-only with a provider that is not on a private address. */
  startupProblems(): Promise<string[]>;
  /** Resolves when the probes started by a write have finished; for tests and shutdown. */
  idle(): Promise<void>;
}

type Kind = "provider" | "role" | "local-only" | "judge-check";

interface ConfigRecord extends StoredRecord {
  readonly kind: Kind;
  readonly name: string;
  /** provider: the fields; role: the setting; local-only: the boolean. */
  readonly value: unknown;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

interface StoredRate {
  readonly hits: number;
  readonly total: number;
  readonly parse: number;
}

interface StoredCheck {
  readonly agreement: number;
  readonly correct: number;
  readonly total: number;
  readonly unparsed: number;
  /** Spec 176: absent in a result stored before it. */
  readonly tpr?: StoredRate;
  readonly tnr?: StoredRate;
  readonly at: string;
  readonly provider: string;
  readonly model: string;
  readonly fingerprint: string;
}

interface Snapshot {
  readonly providers: Map<string, EffectiveProvider>;
  readonly roles: Map<
    ModelRoleName,
    { setting: ModelRoleSetting; source: ModelSource; version: number | null }
  >;
  readonly localOnly: {
    value: boolean;
    source: "file" | "app" | "default";
    version: number | null;
  };
  readonly check: ConfigRecord | null;
}

const PAGE = 100;
const idOf = (kind: Kind, name: string): string => `${kind}:${name}`;
const probeKey = (provider: string, model: string): string => `${provider}\n${model}`;
const fingerprintOf = (p: EffectiveProvider | undefined, model: string): string =>
  JSON.stringify([p?.fields.url ?? null, p?.fields.adapter ?? null, model]);

const invalid = (what: string): GateError =>
  new GateError("models.invalid", `invalid model settings: ${what}`);
const conflict = (): GateError =>
  new GateError("models.conflict", "The model settings changed; reload and try again.");

export const createModelService = (opts: ModelServiceOptions): ModelService => {
  const { store, clock, baseline } = opts;
  const probeTimeout = opts.probeTimeoutMs ?? 15_000;
  const minTpr = opts.judgeMinTpr ?? opts.judgeMinAgreement;
  const minTnr = opts.judgeMinTnr ?? opts.judgeMinAgreement;
  const keyOk = opts.keyAvailable ?? (() => true);
  let snap: Snapshot = emptySnapshot(baseline);
  const adapters = new Map<string, { fp: string; adapter: LlmProviderPort | null }>();
  const probes = new Map<string, ModelProbeView>();
  const tests = new Map<string, { ok: boolean; at: string; detail: string | null }>();
  let pending: Promise<void> = Promise.resolve();

  // ---- The effective set ----

  const adapterOf = (p: EffectiveProvider): LlmProviderPort | null => {
    const fp = JSON.stringify(p.fields);
    const hit = adapters.get(p.name);
    if (hit && hit.fp === fp) return hit.adapter;
    const adapter = opts.createAdapter(p);
    adapters.set(p.name, { fp, adapter });
    return adapter;
  };

  const loadRecords = async (): Promise<ConfigRecord[]> => {
    const out: ConfigRecord[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await store.query<ConfigRecord>(
        "model-config",
        {},
        { limit: PAGE, ...(cursor ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const rebuild = async (): Promise<void> => {
    const records = await loadRecords();
    const providers = new Map<string, EffectiveProvider>();
    for (const [name, fields] of Object.entries(baseline.providers)) {
      providers.set(name, { name, source: "file", overridden: false, version: null, fields });
    }
    const roles: Snapshot["roles"] = new Map();
    for (const r of MODEL_ROLES) {
      const s = baseline.roles[r];
      if (s) roles.set(r, { setting: s, source: "file", version: null });
    }
    let localOnly: Snapshot["localOnly"] = {
      value: baseline.localOnly,
      source: baseline.fromFile ? "file" : "default",
      version: null,
    };
    let check: ConfigRecord | null = null;
    for (const rec of records) {
      if (rec.kind === "judge-check") {
        check = rec;
        continue;
      }
      if (rec.removed) continue;
      if (rec.kind === "provider") {
        const parsed = modelProviderFieldsSchema.safeParse(rec.value);
        if (!parsed.success) continue;
        providers.set(rec.name, {
          name: rec.name,
          source: "app",
          overridden: Object.hasOwn(baseline.providers, rec.name),
          version: rec.version,
          fields: parsed.data,
        });
      } else if (rec.kind === "role") {
        const parsed = modelRoleSettingSchema.safeParse(rec.value);
        if (parsed.success && (MODEL_ROLES as readonly string[]).includes(rec.name)) {
          roles.set(rec.name as ModelRoleName, {
            setting: parsed.data,
            source: "app",
            version: rec.version,
          });
        }
      } else if (rec.kind === "local-only" && typeof rec.value === "boolean") {
        localOnly = { value: rec.value, source: "app", version: rec.version };
      }
    }
    snap = { providers, roles, localOnly, check };
  };

  /** Role overrides of the running async call chain (spec 176 D4); empty everywhere else. */
  const overrides = new AsyncLocalStorage<ReadonlyMap<ModelRoleName, ModelRoleSetting>>();

  const settingOf = (role: ModelRoleName) => {
    const over = overrides.getStore()?.get(role);
    if (over) return { setting: over, source: "app" as const, version: null, fallback: false };
    const own = snap.roles.get(role);
    if (own) return { ...own, fallback: false };
    // The guard role falls back to the judge, then to the answer role (spec 173 D2).
    const via =
      role === "guard" ? (snap.roles.get("judge") ?? snap.roles.get("answer")) : undefined;
    if (via) return { ...via, fallback: true };
    const answer = role === "answer" ? undefined : snap.roles.get("answer");
    return answer ? { ...answer, fallback: true } : null;
  };

  const toolState = (
    p: EffectiveProvider,
    model: string,
  ): "available" | "unavailable" | "unchecked" => {
    if (p.fields.toolCalling === "on") return "available";
    if (p.fields.toolCalling === "off") return "unavailable";
    const pr = probes.get(probeKey(p.name, model));
    if (!pr || pr.state === "unchecked" || pr.state === "error") return "unchecked";
    return pr.state === "ok" ? "available" : "unavailable";
  };

  const verdictOf = (p: EffectiveProvider) => classifyUrl(p.fields.url, opts.resolveHost);

  // ---- The router's directory ----

  const directory: ModelDirectory = {
    resolve(role: LlmPurpose) {
      const s = settingOf(role);
      if (!s) return null;
      const p = snap.providers.get(s.setting.provider);
      if (!p) return null;
      const adapter = adapterOf(p);
      if (!adapter) return null;
      return {
        role,
        provider: p.name,
        model: s.setting.model,
        adapter,
        toolCalling: toolState(p, s.setting.model) === "available",
      };
    },
    async allow(provider) {
      if (!snap.localOnly.value) return;
      const p = snap.providers.get(provider);
      if (!p) return;
      if (!(await verdictOf(p)).local) throw new NotLocalAddressError();
    },
  };
  const llm = createLlmRouter(directory, (a) => {
    const probe = (a as { probe?: (deadline: Date) => Promise<void> }).probe;
    return probe ? probe.bind(a) : undefined;
  });

  // ---- Writes ----

  const guard = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change model settings");
    }
  };

  const loadOne = (kind: Kind, name: string) =>
    store.get<ConfigRecord>("model-config", idOf(kind, name));

  const put = async (
    actor: Actor,
    kind: Kind,
    name: string,
    value: unknown,
    removed: boolean,
    existing: ConfigRecord | null,
    expected: number | null | undefined,
  ): Promise<void> => {
    const live = existing && !existing.removed ? existing : null;
    if (expected !== undefined && (live?.version ?? null) !== expected) throw conflict();
    const next: ConfigRecord = {
      id: idOf(kind, name),
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? clock(),
      kind,
      name,
      value,
      removed,
      updatedAt: clock().toISOString(),
      updatedBy: actorKeyOf(actor),
    };
    try {
      if (existing) await store.compareAndSet("model-config", next.id, existing.version, next);
      else await store.put("model-config", next);
    } catch (err) {
      if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) throw conflict();
      throw err;
    }
  };

  /** Starts the probes after a change; the write has already returned. */
  const reprobe = (): void => {
    pending = pending.then(() => service.refreshProbes()).catch(() => undefined);
  };

  const notLocal = (name: string, note: string): GateError =>
    new GateError(
      "models.not_local",
      `Local-only mode is on, and provider "${name}" is not on a private address: ${note}`,
    );

  // ---- Views ----

  const keyRefOf = (f: ModelProviderFields) =>
    f.keyEnv !== undefined
      ? ({ kind: "env", name: f.keyEnv } as const)
      : f.keyFile !== undefined
        ? ({ kind: "file", name: f.keyFile } as const)
        : null;

  const providerView = async (p: EffectiveProvider): Promise<ModelProviderView> => {
    const v = await verdictOf(p);
    const key = keyRefOf(p.fields);
    const t = tests.get(p.name);
    return {
      name: p.name,
      source: p.source,
      overridden: p.overridden,
      version: p.version,
      adapter: p.fields.adapter,
      url: p.fields.url,
      key,
      keyAvailable: key ? keyOk(key) : null,
      toolCalling: p.fields.toolCalling,
      timeoutMs: p.fields.timeoutMs ?? null,
      local: v.local,
      addressNote: v.note,
      overrides: p.source === "app" ? p.fields : {},
      lastTest: t ? { ok: t.ok, at: t.at, detail: t.detail } : null,
    };
  };

  const roleView = (role: ModelRoleName): ModelRoleView => {
    const own = snap.roles.get(role);
    const s = settingOf(role);
    const p = s ? snap.providers.get(s.setting.provider) : undefined;
    const fileValue = baseline.roles[role] ?? null;
    const pr =
      s && p && p.fields.toolCalling === "auto"
        ? probes.get(probeKey(p.name, s.setting.model))
        : undefined;
    return {
      role,
      provider: s?.setting.provider ?? null,
      model: s?.setting.model ?? null,
      source: s ? s.source : null,
      version: own?.source === "app" ? own.version : null,
      fallback: s?.fallback ?? false,
      resolved: p !== undefined,
      toolCalling: s && p ? toolState(p, s.setting.model) : null,
      probe: pr ?? null,
      fileValue: own?.source === "app" ? fileValue : null,
    };
  };

  const judgeFingerprint = (): { provider: string; model: string; fp: string } | null => {
    const s = settingOf("judge");
    if (!s) return null;
    return {
      provider: s.setting.provider,
      model: s.setting.model,
      fp: fingerprintOf(snap.providers.get(s.setting.provider), s.setting.model),
    };
  };

  const rateView = (r: StoredRate): JudgeRate => rateOfTally(r);

  const checkView = (): ModelJudgeCheckView | null => {
    const rec = snap.check;
    if (!rec || rec.removed) return null;
    const c = rec.value as StoredCheck;
    const cur = judgeFingerprint();
    const legacy = c.tpr === undefined || c.tnr === undefined;
    const tpr = c.tpr ? rateView(c.tpr) : null;
    const tnr = c.tnr ? rateView(c.tnr) : null;
    // A rate with no case at all cannot meet a bar.
    const below: JudgeBarName[] = legacy
      ? c.agreement < Math.min(minTpr, minTnr)
        ? ["agreement"]
        : []
      : [
          ...((tpr?.rate ?? 0) < minTpr ? (["tpr"] as const) : []),
          ...((tnr?.rate ?? 0) < minTnr ? (["tnr"] as const) : []),
        ];
    return {
      agreement: c.agreement,
      correct: c.correct,
      total: c.total,
      unparsed: c.unparsed,
      tpr,
      tnr,
      legacy,
      at: c.at,
      provider: c.provider,
      model: c.model,
      // An old result shows agreement only and is always stale: it never measured the two rates.
      stale: legacy || cur === null || cur.fp !== c.fingerprint,
      belowBar: below.length > 0,
      below,
    };
  };

  const offLan = async (): Promise<ModelOffLanItem[]> => {
    const items: ModelOffLanItem[] = [];
    const check = async (
      name: string,
      kind: "model" | "integration",
      url: string,
      sends: string,
    ) => {
      const v = await classifyUrl(url, opts.resolveHost);
      if (v.local) return;
      let endpoint = url;
      try {
        const u = new URL(url);
        endpoint = `${u.protocol}//${u.host}`;
      } catch {
        // Shown as written.
      }
      items.push({ name, kind, endpoint, local: false, note: v.note, sends });
    };
    for (const p of snap.providers.values()) {
      if (p.fields.adapter === "fake") continue;
      await check(
        `Model provider ${p.name}`,
        "model",
        p.fields.url,
        "Questions, the sources found for them, and the text of drafts, for the roles that use it.",
      );
    }
    for (const i of opts.integrations?.() ?? []) await check(i.name, "integration", i.url, i.sends);
    return items;
  };

  /** One tool-calling probe of a provider and model; the result is kept for `toolState`. */
  const probeOne = async (p: EffectiveProvider, model: string): Promise<void> => {
    const key = probeKey(p.name, model);
    const at = clock().toISOString();
    const adapter = adapterOf(p);
    if (!adapter?.probeTools) {
      probes.set(key, { state: "unchecked", at, detail: "This adapter cannot be probed." });
      return;
    }
    try {
      await directory.allow(p.name);
      const ok = await adapter.probeTools({
        model,
        deadline: new Date(clock().getTime() + probeTimeout),
      });
      probes.set(key, { state: ok ? "ok" : "no-tools", at, detail: null });
    } catch (err) {
      const msg =
        err instanceof Error ? redactSecrets(err.message).slice(0, 200) : "the probe failed";
      probes.set(key, { state: "error", at, detail: msg });
    }
  };

  // ---- The service ----

  const service: ModelService = {
    llm,
    fromFile: baseline.fromFile,
    judgeMinAgreement: opts.judgeMinAgreement,
    judgeMinTpr: minTpr,
    judgeMinTnr: minTnr,

    load: rebuild,

    async list() {
      await rebuild();
      const providers = await Promise.all(
        [...snap.providers.values()].sort((a, b) => a.name.localeCompare(b.name)).map(providerView),
      );
      return {
        fromFile: baseline.fromFile,
        readOnly: false,
        localOnly: { ...snap.localOnly },
        providers,
        roles: MODEL_ROLES.map(roleView),
        judge: {
          minAgreement: opts.judgeMinAgreement,
          minTpr,
          minTnr,
          check: checkView(),
        },
        offLan: await offLan(),
      };
    },

    async setProvider(actor, name, fields, expectedVersion) {
      guard(actor);
      if (!MODEL_PROVIDER_NAME_PATTERN.test(name)) throw invalid("name");
      const parsed = modelProviderFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid(
          [
            ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
          ].join(", "),
        );
      }
      await rebuild();
      if (snap.localOnly.value) {
        const v = await classifyUrl(parsed.data.url, opts.resolveHost);
        if (!v.local) throw notLocal(name, v.note);
      }
      const existing = await loadOne("provider", name);
      const live = existing && !existing.removed ? existing : null;
      const previous = live ? (live.value as ModelProviderFields) : null;
      await put(actor, "provider", name, parsed.data, false, existing, expectedVersion);
      await rebuild();
      reprobe();
      const p = snap.providers.get(name) as EffectiveProvider;
      return { provider: await providerView(p), previous };
    },

    async removeProvider(actor, name, expectedVersion) {
      guard(actor);
      const existing = await loadOne("provider", name);
      const live = existing && !existing.removed ? existing : null;
      if (!live)
        throw new GateError("models.not_found", "The app holds no settings for that provider.");
      await rebuild();
      if (!Object.hasOwn(baseline.providers, name)) {
        const user = MODEL_ROLES.find((r) => snap.roles.get(r)?.setting.provider === name);
        if (user) {
          throw new GateError(
            "models.in_use",
            `Provider "${name}" is the ${user} role's provider; choose another provider for that role first.`,
          );
        }
      }
      await put(actor, "provider", name, live.value, true, existing, expectedVersion);
      await rebuild();
      reprobe();
      return { name, removed: live.value as ModelProviderFields };
    },

    async setRole(actor, role, value, expectedVersion) {
      guard(actor);
      let setting: ModelRoleSetting | null = null;
      if (value !== null) {
        const parsed = modelRoleSettingSchema.safeParse(value);
        if (!parsed.success) throw invalid("role");
        setting = parsed.data;
      }
      await rebuild();
      if (setting && !snap.providers.has(setting.provider)) {
        throw new GateError(
          "models.not_found",
          `There is no provider named "${setting.provider}".`,
        );
      }
      const existing = await loadOne("role", role);
      const live = existing && !existing.removed ? existing : null;
      const previous = live ? (live.value as ModelRoleSetting) : null;
      if (!setting && !live) {
        return { role: roleView(role), previous: null };
      }
      await put(actor, "role", role, setting, setting === null, existing, expectedVersion);
      await rebuild();
      reprobe();
      return { role: roleView(role), previous };
    },

    async setLocalOnly(actor, value, expectedVersion) {
      guard(actor);
      await rebuild();
      if (value) {
        const bad: string[] = [];
        for (const p of snap.providers.values()) {
          const v = await verdictOf(p);
          if (!v.local) bad.push(`"${p.name}" (${v.note})`);
        }
        if (bad.length > 0) {
          throw new GateError(
            "models.not_local",
            `Local-only mode cannot be turned on: ${bad.join("; ")}. Point these providers at private addresses or remove them first.`,
          );
        }
      }
      const existing = await loadOne("local-only", "local-only");
      const previous = existing && !existing.removed ? (existing.value as boolean) : null;
      await put(actor, "local-only", "local-only", value, false, existing, expectedVersion);
      await rebuild();
      return { localOnly: value, previous };
    },

    async test(actor, name, model) {
      guard(actor);
      await rebuild();
      const at = clock().toISOString();
      const p = snap.providers.get(name);
      if (!p) throw new GateError("models.not_found", `There is no provider named "${name}".`);
      const chosen =
        model ??
        MODEL_ROLES.map((r) => snap.roles.get(r)?.setting).find((s) => s?.provider === name)
          ?.model ??
        null;
      const done = (ok: boolean, detail: string | null): ModelTestResult => {
        tests.set(name, { ok, at, detail });
        return { name, model: chosen, ok, detail, at };
      };
      if (chosen === null)
        return done(false, "No model is chosen for this provider; name one to test.");
      try {
        await directory.allow(name);
        const adapter = adapterOf(p);
        if (!adapter) return done(false, "This provider's adapter is not available.");
        await adapter.complete({
          purpose: "answer",
          model: chosen,
          messages: [{ role: "user", content: "Reply with the single word: ok" }],
          maxTokens: 16,
          deadline: new Date(clock().getTime() + probeTimeout),
        });
        const result = done(true, null);
        await service.refreshProbes();
        return result;
      } catch (err) {
        if (err instanceof NotLocalAddressError) return done(false, err.message);
        const msg =
          err instanceof Error ? redactSecrets(err.message).slice(0, 200) : "the call failed";
        return done(false, msg);
      }
    },

    async runJudgeCheck(actor) {
      guard(actor);
      await rebuild();
      const cur = judgeFingerprint();
      if (!cur)
        throw new GateError("models.unavailable", "No model is configured for the judge role.");
      const cases = opts.judgeCases ?? [];
      if (cases.length === 0) {
        throw new GateError("models.unavailable", "No judge calibration cases are loaded.");
      }
      const deadline = new Date(clock().getTime() + (opts.judgeCheckTimeoutMs ?? 120_000));
      const tally = await measureJudge({ cases, llm, deadline });
      const total = cases.length;
      const correct = tally.supported.hits + tally.unsupported.hits;
      const stored: StoredCheck = {
        agreement: total === 0 ? 0 : correct / total,
        correct,
        total,
        unparsed: tally.supported.parse + tally.unsupported.parse,
        // The positive class is "unsupported": catching a bad citation is the job.
        tpr: tally.unsupported,
        tnr: tally.supported,
        at: clock().toISOString(),
        provider: cur.provider,
        model: cur.model,
        fingerprint: cur.fp,
      };
      const existing = await loadOne("judge-check", "judge");
      await put(actor, "judge-check", "judge", stored, false, existing, undefined);
      await rebuild();
      return checkView() as ModelJudgeCheckView;
    },

    async judgeCheck() {
      await rebuild();
      return checkView();
    },

    async refreshProbes() {
      const seen = new Set<string>();
      for (const role of MODEL_ROLES) {
        const s = settingOf(role);
        const p = s ? snap.providers.get(s.setting.provider) : undefined;
        if (!s || !p || p.fields.toolCalling !== "auto") continue;
        const key = probeKey(p.name, s.setting.model);
        if (seen.has(key)) continue;
        seen.add(key);
        await probeOne(p, s.setting.model);
      }
    },

    async withRoleOverride(role, setting, fn) {
      await rebuild();
      const p = snap.providers.get(setting.provider);
      if (!p) {
        throw new GateError(
          "models.not_found",
          `There is no provider named "${setting.provider}".`,
        );
      }
      // A model the roles never named has no probe yet; the tool phase needs to know.
      if (role === "tools" && p.fields.toolCalling === "auto") {
        await probeOne(p, setting.model).catch(() => undefined);
      }
      const next = new Map(overrides.getStore() ?? []);
      next.set(role, setting);
      return overrides.run(next, fn);
    },

    async configuredModels() {
      await rebuild();
      return {
        roles: MODEL_ROLES.flatMap((role) => {
          const own = snap.roles.get(role)?.setting;
          return own ? [{ role, provider: own.provider, model: own.model }] : [];
        }),
        providers: [...snap.providers.keys()].sort(),
      };
    },

    toolsAvailable: () => directory.resolve("tools")?.toolCalling === true,

    async startupProblems() {
      await rebuild();
      if (!snap.localOnly.value) return [];
      const out: string[] = [];
      for (const p of snap.providers.values()) {
        const v = await verdictOf(p);
        if (!v.local) out.push(`provider "${p.name}": ${v.note}`);
      }
      return out;
    },

    idle: () => pending,
  };
  return service;
};

function emptySnapshot(b: ModelsBaseline): Snapshot {
  const providers = new Map<string, EffectiveProvider>();
  for (const [name, fields] of Object.entries(b.providers)) {
    providers.set(name, { name, source: "file", overridden: false, version: null, fields });
  }
  const roles: Snapshot["roles"] = new Map();
  for (const r of MODEL_ROLES) {
    const s = b.roles[r];
    if (s) roles.set(r, { setting: s, source: "file", version: null });
  }
  return {
    providers,
    roles,
    localOnly: { value: b.localOnly, source: b.fromFile ? "file" : "default", version: null },
    check: null,
  };
}
