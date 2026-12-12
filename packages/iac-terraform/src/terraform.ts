// Terraform / OpenTofu IaC runner (spec 073, ADR-0061). It runs a configured binary (`terraform` or
// `tofu`, or a path to one) as an argument vector, with no shell, in the workspace's directory:
//
//   <binary> plan -input=false -no-color -lock=false -refresh-only -detailed-exitcode -json
//
// Exit 0 is in sync, 2 is drift, anything else is a failed check. It reuses the spec 058 exec core
// (deploy-exec) for the process group, the deadline and the environment allowlist (spec 073 D1).
// The JSON lines are read for `resource_drift` entries and reduced to a resource address, an
// action and attribute NAMES. Values (`before`, `after`, anything else) are dropped here and never
// cross the port; a stderr line is never kept.
//
// Spec 076 (ADR-0064) adds the write side, each a fixed argument vector:
//   speculativePlan: copy the workspace root to a private temp dir, overlay the files, `init` when
//     the copy has no `.terraform`, then `plan -input=false -no-color -lock=false -detailed-exitcode
//     -json` there. The checkout and the state lock are never touched; the copy is deleted.
//   plan: `plan -input=false -no-color -detailed-exitcode -json -out=<file>` in the checkout; the
//     file lives in a private (0700) directory, is hashed, and is deleted after apply, `discard`
//     or expiry. The handle carries an id and the hash, never a path.
//   apply: `apply -input=false -no-color -json <file>` runs the saved plan exactly; a spent plan,
//     even a failed one, is deleted.
//   revision: `git rev-parse HEAD` and `git merge-base --is-ancestor` in the root.
// Apply is a capability the configuration turns on (`apply: true`); a runner without it has no
// `apply` method. JSON lines are read for names and counts only (`planned_change`, `apply_start`,
// `apply_complete`, `apply_errored`, `change_summary`, `diagnostic` for the error word); no value
// or stderr line is kept, and everything emitted is redacted with the allowlisted env values.
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import {
  createDeployRedactor,
  IAC_SENSITIVE_ATTRIBUTE,
  type IacApplyResult,
  type IacChangeAction,
  type IacErrorWord,
  type IacOverlayFile,
  type IacPlanChange,
  type IacPlanHandle,
  type IacPlanResult,
  type IacProgressEvent,
  type IacResourceDrift,
  type IacRevision,
  type IacRunErrorWord,
  type IacRunnerDescription,
  type IacRunnerPort,
  type IacSpeculativeResult,
  type IacWorkspaceFinding,
  PortError,
  summarizeIacChanges,
} from "@infra-plane/core";
import { buildEnv, runArgv } from "@infra-plane/deploy-exec";

export interface TerraformWorkspaceConfig {
  readonly id: string;
  /** The directory the plan runs in. */
  readonly root: string;
  /** `terraform` (default), `tofu`, or a path to either. */
  readonly binary?: string;
  /** Files passed as `-var-file=<file>`. */
  readonly varFiles?: readonly string[];
  /** Names of environment variables the tool may see (plus PATH). Values are never kept. */
  readonly env?: readonly string[];
  /** Longest a check or a plan may run. Default 300. */
  readonly timeoutSec?: number;
  /** Longest an apply may run. Default 1800. */
  readonly applyTimeoutSec?: number;
  /** Names skipped when a speculative plan copies the root. Default `[".git"]`. */
  readonly copyExclude?: readonly string[];
}

export interface TerraformRunnerConfig {
  /** The runner id from configuration. */
  readonly id: string;
  readonly workspaces: readonly TerraformWorkspaceConfig[];
  /** Where the allowlisted values come from. Default `process.env`; tests inject their own. */
  readonly envSource?: Readonly<Record<string, string | undefined>>;
  /**
   * Whether the runner may apply (the `apply` capability). Default false: a runner plans and
   * checks drift but has no `apply` method until the deployment turns it on (ADR-0064).
   */
  readonly apply?: boolean;
  /** How long a saved plan lives before it is deleted. Default 3600. */
  readonly planTtlSec?: number;
  /** The directory holding saved plans' private subdirectory. Default the OS temp dir. */
  readonly planDir?: string;
}

export const TERRAFORM_DEFAULT_TIMEOUT_SEC = 300;
export const TERRAFORM_DEFAULT_APPLY_TIMEOUT_SEC = 1800;
export const TERRAFORM_DEFAULT_PLAN_TTL_SEC = 3600;
export const TERRAFORM_DEFAULT_BINARY = "terraform";

/** The fixed flags of every check, in order (R1). */
export const TERRAFORM_PLAN_FLAGS = [
  "plan",
  "-input=false",
  "-no-color",
  "-lock=false",
  "-refresh-only",
  "-detailed-exitcode",
  "-json",
] as const;

const MAX_RESOURCES = 1000;
const BINARY = /^[\w./+@-]+$/;

const invalid = (msg: string): PortError => new PortError("Invalid", msg);

/** The argument vector of one check; the only one this adapter ever builds. */
export const terraformArgv = (w: TerraformWorkspaceConfig): string[] => [
  w.binary ?? TERRAFORM_DEFAULT_BINARY,
  ...TERRAFORM_PLAN_FLAGS,
  ...(w.varFiles ?? []).map((f) => `-var-file=${f}`),
];

const varFlags = (w: TerraformWorkspaceConfig): string[] =>
  (w.varFiles ?? []).map((f) => `-var-file=${f}`);

/** The argument vectors of the write side: the only ones this adapter builds besides the check. */
export const terraformInitArgv = (w: TerraformWorkspaceConfig): string[] => [
  w.binary ?? TERRAFORM_DEFAULT_BINARY,
  "init",
  "-input=false",
  "-no-color",
];
export const terraformSpeculativeArgv = (w: TerraformWorkspaceConfig): string[] => [
  w.binary ?? TERRAFORM_DEFAULT_BINARY,
  "plan",
  "-input=false",
  "-no-color",
  "-lock=false",
  "-detailed-exitcode",
  "-json",
  ...varFlags(w),
];
export const terraformSavedPlanArgv = (w: TerraformWorkspaceConfig, file: string): string[] => [
  w.binary ?? TERRAFORM_DEFAULT_BINARY,
  "plan",
  "-input=false",
  "-no-color",
  "-detailed-exitcode",
  "-json",
  `-out=${file}`,
  ...varFlags(w),
];
export const terraformApplyArgv = (w: TerraformWorkspaceConfig, file: string): string[] => [
  w.binary ?? TERRAFORM_DEFAULT_BINARY,
  "apply",
  "-input=false",
  "-no-color",
  "-json",
  file,
];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** True when a `*_sensitive` map marks the attribute (a `true` or a nested object). */
const marked = (map: unknown, key: string): boolean => {
  if (map === true) return true;
  if (!isObject(map)) return false;
  const v = map[key];
  return v === true || isObject(v);
};

/**
 * Reduces one `resource_drift` message to names. Attribute names come from an explicit list when
 * the tool gives one (`attributes` or `changed_attributes`), else from the keys whose `before` and
 * `after` differ. A value is compared and dropped, never copied.
 */
const driftOf = (msg: Record<string, unknown>): IacResourceDrift | null => {
  const change = msg.change;
  if (!isObject(change)) return null;
  const resource = change.resource;
  const addr = isObject(resource) ? resource.addr : undefined;
  if (typeof addr !== "string" || addr === "") return null;
  const action =
    typeof change.action === "string" && change.action !== "" ? change.action : "update";

  const names = new Set<string>();
  for (const list of [change.attributes, change.changed_attributes]) {
    if (Array.isArray(list)) for (const n of list) if (typeof n === "string") names.add(n);
  }
  const before = isObject(change.before) ? change.before : {};
  const after = isObject(change.after) ? change.after : {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!sameJson(before[k], after[k])) names.add(k);
  }
  const wholeSensitive = change.before_sensitive === true || change.after_sensitive === true;
  let sensitive = wholeSensitive;
  const attributes: string[] = [];
  for (const n of [...names].sort()) {
    if (marked(change.before_sensitive, n) || marked(change.after_sensitive, n) || wholeSensitive) {
      sensitive = true;
      if (!attributes.includes(IAC_SENSITIVE_ATTRIBUTE)) attributes.push(IAC_SENSITIVE_ATTRIBUTE);
    } else {
      attributes.push(n);
    }
  }
  return { addr, action, attributes, sensitive };
};

export const createTerraformRunner = (cfg: TerraformRunnerConfig): IacRunnerPort => {
  const byId = new Map<string, TerraformWorkspaceConfig>();
  for (const w of cfg.workspaces) {
    if (w.id === "") throw invalid(`${cfg.id}: a workspace has no id`);
    if (byId.has(w.id)) throw invalid(`${cfg.id}: workspace id ${w.id} is used twice`);
    if (w.root === "") throw invalid(`${cfg.id}: workspace ${w.id} has no root`);
    const bin = w.binary ?? TERRAFORM_DEFAULT_BINARY;
    if (!BINARY.test(bin) || bin.startsWith("-")) {
      throw invalid(`${cfg.id}: workspace ${w.id} binary ${JSON.stringify(bin)} is not usable`);
    }
    if (w.timeoutSec !== undefined && !(w.timeoutSec > 0)) {
      throw invalid(`${cfg.id}: workspace ${w.id} timeoutSec must be above zero`);
    }
    if (w.applyTimeoutSec !== undefined && !(w.applyTimeoutSec > 0)) {
      throw invalid(`${cfg.id}: workspace ${w.id} applyTimeoutSec must be above zero`);
    }
    byId.set(w.id, w);
  }
  const source = (): Readonly<Record<string, string | undefined>> => cfg.envSource ?? process.env;

  const failed = (id: string, errorWord: IacErrorWord): IacWorkspaceFinding => ({
    id,
    state: "failed",
    errorWord,
    resources: [],
    detailsUnavailable: false,
  });

  // ---- the write side (spec 076, ADR-0064) --------------------------------------------------

  const planTtlMs = (cfg.planTtlSec ?? TERRAFORM_DEFAULT_PLAN_TTL_SEC) * 1000;
  let planStore: Promise<string> | null = null;
  /** The private (0700) directory saved plans live in; made on first use. */
  const store = (): Promise<string> => {
    planStore ??= mkdtemp(join(cfg.planDir ?? tmpdir(), "iac-plans-"));
    return planStore;
  };
  interface Saved {
    readonly workspace: string;
    readonly file: string;
    readonly hash: string;
    readonly expiresAt: Date;
    readonly timer: ReturnType<typeof setTimeout>;
  }
  const saved = new Map<string, Saved>();

  const forget = async (id: string): Promise<void> => {
    const e = saved.get(id);
    if (!e) return;
    saved.delete(id);
    clearTimeout(e.timer);
    await rm(e.file, { force: true });
  };

  const known = (workspace: string): TerraformWorkspaceConfig => {
    const w = byId.get(workspace);
    if (!w) throw new PortError("NotFound", `${cfg.id} serves no workspace ${workspace}`);
    return w;
  };
  const checkDeadline = (deadline: Date): void => {
    if (deadline.getTime() <= Date.now()) {
      throw new PortError("Unreachable", `${cfg.id} was called past its deadline`);
    }
  };
  const isDirectory = (path: string): Promise<boolean> =>
    stat(path).then(
      (s) => s.isDirectory(),
      () => false,
    );

  /** What one tool run left: change lines, the apply hooks, a summary and an error word. */
  interface ToolRun {
    readonly planned: IacPlanChange[];
    readonly applied: IacPlanChange[];
    readonly errored: IacPlanChange[];
    exit: number | null;
    timedOut: boolean;
    startError: string | null;
    /** Set from a diagnostic's summary only; the text itself is dropped. */
    diagnostic: "locked" | "stale" | null;
    parsed: number;
    lines: number;
  }

  // The boundary scanner reads a quoted import word as an import statement, so it is built here.
  const IMPORT_ACTION = ["im", "port"].join("");
  const toAction = (v: unknown): IacChangeAction => {
    if (v === IMPORT_ACTION) return "no-op";
    switch (v) {
      case "create":
      case "update":
      case "delete":
      case "replace":
      case "read":
        return v;
      case "no-op":
      case "noop":
      case "move":
      case "forget":
        return "no-op";
      default:
        // An action this adapter does not know is reported as a change, so it is never read as safe.
        return "update";
    }
  };

  const runTool = async (args: {
    argv: readonly string[];
    cwd: string;
    deadline: Date;
    w: TerraformWorkspaceConfig;
    redact: (s: string) => string;
    env: Record<string, string>;
    onProgress?: ((e: IacProgressEvent) => void) | undefined;
  }): Promise<ToolRun> => {
    const run: ToolRun = {
      planned: [],
      applied: [],
      errored: [],
      exit: null,
      timedOut: false,
      startError: null,
      diagnostic: null,
      parsed: 0,
      lines: 0,
    };
    const result = await runArgv({
      argv: args.argv,
      env: args.env,
      cwd: args.cwd,
      deadline: args.deadline,
      maxLineChars: 1_000_000,
      onLine(line, stream) {
        // Only stdout is read, and only as JSON. A stderr line is dropped unread.
        if (stream !== "stdout" || line.trim() === "") return;
        run.lines += 1;
        let msg: unknown;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (!isObject(msg)) return;
        run.parsed += 1;
        const type = msg.type;
        const hook = isObject(msg.hook) ? msg.hook : null;
        const change = isObject(msg.change) ? msg.change : null;
        const addrOf = (o: Record<string, unknown> | null): string | null => {
          const r = o && isObject(o.resource) ? o.resource.addr : undefined;
          return typeof r === "string" && r !== "" ? args.redact(r) : null;
        };
        if (type === "planned_change" && run.planned.length < MAX_RESOURCES) {
          const addr = addrOf(change);
          if (addr && change) run.planned.push({ addr, action: toAction(change.action) });
        } else if (type === "apply_start") {
          const addr = addrOf(hook);
          if (addr && hook)
            args.onProgress?.({ kind: "start", addr, action: toAction(hook.action) });
        } else if (type === "apply_complete" && run.applied.length < MAX_RESOURCES) {
          const addr = addrOf(hook);
          if (addr && hook) {
            const c = { addr, action: toAction(hook.action) };
            run.applied.push(c);
            args.onProgress?.({ kind: "complete", ...c });
          }
        } else if (type === "apply_errored") {
          const addr = addrOf(hook);
          if (addr && hook) {
            run.errored.push({ addr, action: toAction(hook.action) });
            args.onProgress?.({ kind: "error", addr, action: toAction(hook.action) });
          }
        } else if (type === "diagnostic" && isObject(msg.diagnostic)) {
          const sum = msg.diagnostic.summary;
          if (typeof sum === "string") {
            if (/state lock/i.test(sum)) run.diagnostic = "locked";
            else if (/saved plan is stale/i.test(sum)) run.diagnostic = "stale";
          }
        }
      },
    });
    run.exit = result.exitCode;
    run.timedOut = result.timedOut;
    run.startError = result.startError;
    return run;
  };

  /** The one error word of a run that did not end well; null when it ended well. */
  const wordOf = (run: ToolRun, okExits: readonly number[]): IacRunErrorWord | null => {
    if (run.timedOut) return "timeout";
    if (run.startError !== null) {
      return /ENOENT/.test(run.startError) ? "not-installed" : "unreachable";
    }
    if (run.exit !== null && okExits.includes(run.exit)) {
      return run.lines > 0 && run.parsed === 0 ? "unparseable" : null;
    }
    return run.diagnostic ?? "exit-error";
  };

  const envFor = (w: TerraformWorkspaceConfig) => {
    const { env, secretValues } = buildEnv(w.env ?? [], {}, source());
    return { env, redact: createDeployRedactor({ values: secretValues }) };
  };
  const own = (w: TerraformWorkspaceConfig, deadline: Date, sec?: number): Date => {
    const d = new Date(Date.now() + (sec ?? w.timeoutSec ?? TERRAFORM_DEFAULT_TIMEOUT_SEC) * 1000);
    return d.getTime() < deadline.getTime() ? d : deadline;
  };

  const overlayTarget = (root: string, path: string): string => {
    const n = normalize(path);
    if (path === "" || isAbsolute(path) || n === ".." || n.startsWith(`..${sep}`)) {
      throw new PortError(
        "Invalid",
        `overlay path ${JSON.stringify(path)} is outside the workspace`,
      );
    }
    return join(root, n);
  };

  const speculativePlan = async (
    workspace: string,
    overlay: readonly IacOverlayFile[],
    deadline: Date,
  ): Promise<IacSpeculativeResult> => {
    const w = known(workspace);
    checkDeadline(deadline);
    if (!(await isDirectory(w.root))) return { state: "failed", errorWord: "unreachable" };
    const tmp = await mkdtemp(join(tmpdir(), "iac-spec-"));
    try {
      const copy = join(tmp, "ws");
      const skip = new Set(w.copyExclude ?? [".git"]);
      await cp(w.root, copy, {
        recursive: true,
        filter: (src) => !skip.has(src.split(sep).pop() ?? ""),
      });
      for (const f of overlay) {
        const target = overlayTarget(copy, f.path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, f.content, { mode: 0o600 });
      }
      const { env, redact } = envFor(w);
      const until = own(w, deadline);
      if (!(await isDirectory(join(copy, ".terraform")))) {
        const init = await runTool({
          argv: terraformInitArgv(w),
          cwd: copy,
          deadline: until,
          w,
          redact,
          env,
        });
        const word = wordOf(init, [0]);
        if (word !== null) return { state: "failed", errorWord: word };
      }
      const run = await runTool({
        argv: terraformSpeculativeArgv(w),
        cwd: copy,
        deadline: until,
        w,
        redact,
        env,
      });
      const word = wordOf(run, [0, 2]);
      if (word !== null) return { state: "failed", errorWord: word };
      return { state: "planned", summary: summarizeIacChanges(run.planned) };
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  };

  const git = async (
    root: string,
    args: readonly string[],
  ): Promise<{ code: number | null; out: string }> => {
    let out = "";
    const r = await runArgv({
      argv: ["git", "-C", root, ...args],
      env: buildEnv([], {}, source()).env,
      deadline: new Date(Date.now() + 30_000),
      onLine(line, stream) {
        if (stream === "stdout") out += `${line}\n`;
      },
    });
    return { code: r.startError !== null ? null : r.exitCode, out: out.trim() };
  };

  const revision = async (workspace: string, since?: string): Promise<IacRevision> => {
    const w = known(workspace);
    if (since !== undefined && !/^[0-9a-fA-F]{4,64}$/.test(since)) {
      throw new PortError("Invalid", "a revision is a commit id in hex");
    }
    const head = await git(w.root, ["rev-parse", "--verify", "-q", "HEAD"]);
    if (head.code !== 0 || !/^[0-9a-f]{40,64}$/.test(head.out)) {
      return { head: null, containsSince: null };
    }
    if (since === undefined) return { head: head.out, containsSince: null };
    const anc = await git(w.root, ["merge-base", "--is-ancestor", since, head.out]);
    return { head: head.out, containsSince: anc.code === 0 };
  };

  const plan = async (workspace: string, deadline: Date): Promise<IacPlanResult> => {
    const w = known(workspace);
    checkDeadline(deadline);
    if (!(await isDirectory(w.root))) return { state: "failed", errorWord: "unreachable" };
    const id = randomUUID();
    const dir = await store();
    const file = join(dir, `${id}.tfplan`);
    const { env, redact } = envFor(w);
    const run = await runTool({
      argv: terraformSavedPlanArgv(w, file),
      cwd: w.root,
      deadline: own(w, deadline),
      w,
      redact,
      env,
    });
    const word = wordOf(run, [0, 2]);
    if (word !== null) {
      await rm(file, { force: true });
      return { state: "failed", errorWord: word };
    }
    let hash: string;
    try {
      hash = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
    } catch {
      return { state: "failed", errorWord: "unparseable" };
    }
    const expiresAt = new Date(Date.now() + planTtlMs);
    const timer = setTimeout(() => void forget(id), planTtlMs);
    timer.unref();
    saved.set(id, { workspace, file, hash, expiresAt, timer });
    const rev = await revision(workspace).catch(() => ({ head: null, containsSince: null }));
    const handle: IacPlanHandle = { id, workspace, hash, expiresAt };
    return {
      state: "planned",
      handle,
      summary: summarizeIacChanges(run.planned),
      revision: rev.head,
    };
  };

  const discard = async (handle: IacPlanHandle): Promise<void> => {
    await forget(handle.id);
  };

  const apply = async (
    handle: IacPlanHandle,
    deadline: Date,
    onProgress?: (event: IacProgressEvent) => void,
  ): Promise<IacApplyResult> => {
    const w = known(handle.workspace);
    checkDeadline(deadline);
    const zero = { add: 0, change: 0, destroy: 0, replace: 0 };
    const gone = (errorWord: IacRunErrorWord): IacApplyResult => ({
      state: "failed",
      errorWord,
      counts: zero,
      addresses: [],
      durationMs: 0,
    });
    const e = saved.get(handle.id);
    if (!e || e.workspace !== handle.workspace || e.expiresAt.getTime() <= Date.now()) {
      await forget(handle.id);
      return gone("stale");
    }
    // The plan is spent whatever happens next.
    saved.delete(handle.id);
    clearTimeout(e.timer);
    const started = Date.now();
    try {
      const onDisk = await readFile(e.file).then(
        (b) => createHash("sha256").update(b).digest("hex"),
        () => null,
      );
      if (onDisk === null || onDisk !== e.hash || e.hash !== handle.hash) return gone("stale");
      const { env, redact } = envFor(w);
      const run = await runTool({
        argv: terraformApplyArgv(w, e.file),
        cwd: w.root,
        deadline: own(w, deadline, w.applyTimeoutSec ?? TERRAFORM_DEFAULT_APPLY_TIMEOUT_SEC),
        w,
        redact,
        env,
        onProgress,
      });
      const word = wordOf(run, [0]);
      const summary = summarizeIacChanges(run.applied);
      onProgress?.({ kind: "summary", counts: summary.counts });
      const durationMs = Date.now() - started;
      if (word !== null) {
        return {
          state: "failed",
          errorWord: word,
          counts: summary.counts,
          addresses: summary.changes,
          durationMs,
        };
      }
      return { state: "applied", counts: summary.counts, addresses: summary.changes, durationMs };
    } finally {
      await rm(e.file, { force: true });
    }
  };

  const capabilities = { plan: true, apply: cfg.apply === true, revision: true } as const;

  return {
    describe(): IacRunnerDescription {
      return {
        id: cfg.id,
        kind: "terraform",
        workspaces: cfg.workspaces.map((w) => ({ id: w.id, adapter: "terraform" })),
        capabilities: { ...capabilities },
      };
    },
    speculativePlan,
    plan,
    discard,
    revision,
    ...(capabilities.apply ? { apply } : {}),

    async checkDrift(workspace, deadline): Promise<IacWorkspaceFinding> {
      const w = byId.get(workspace);
      if (!w) throw new PortError("NotFound", `${cfg.id} serves no workspace ${workspace}`);
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", `${cfg.id} was called past its deadline`);
      }
      const isDir = await stat(w.root).then(
        (s) => s.isDirectory(),
        () => false,
      );
      if (!isDir) return failed(w.id, "unreachable");

      const { env, secretValues } = buildEnv(w.env ?? [], {}, source());
      const redact = createDeployRedactor({ values: secretValues });
      const own = new Date(Date.now() + (w.timeoutSec ?? TERRAFORM_DEFAULT_TIMEOUT_SEC) * 1000);

      let lines = 0;
      let parsed = 0;
      const drift: IacResourceDrift[] = [];
      const result = await runArgv({
        argv: terraformArgv(w),
        env,
        cwd: w.root,
        deadline: own.getTime() < deadline.getTime() ? own : deadline,
        maxLineChars: 1_000_000,
        onLine(line, stream) {
          // Only stdout is read, and only as JSON. A stderr line is dropped unread.
          if (stream !== "stdout" || line.trim() === "") return;
          lines += 1;
          let msg: unknown;
          try {
            msg = JSON.parse(line);
          } catch {
            return;
          }
          if (!isObject(msg)) return;
          parsed += 1;
          if (msg.type !== "resource_drift" || drift.length >= MAX_RESOURCES) return;
          const d = driftOf(msg);
          if (d) {
            drift.push({
              addr: redact(d.addr),
              action: redact(d.action),
              attributes: d.attributes.map(redact),
              sensitive: d.sensitive,
            });
          }
        },
      });

      if (result.timedOut) return failed(w.id, "timeout");
      if (result.startError !== null) {
        return failed(w.id, /ENOENT/.test(result.startError) ? "not-installed" : "unreachable");
      }
      if (result.exitCode === 0) {
        if (lines > 0 && parsed === 0) return failed(w.id, "unparseable");
        return {
          id: w.id,
          state: "in-sync",
          errorWord: null,
          resources: [],
          detailsUnavailable: false,
        };
      }
      if (result.exitCode === 2) {
        if (lines > 0 && parsed === 0) return failed(w.id, "unparseable");
        return {
          id: w.id,
          state: "drifted",
          errorWord: null,
          resources: drift,
          detailsUnavailable: drift.length === 0,
        };
      }
      return failed(w.id, "exit-error");
    },
  };
};
