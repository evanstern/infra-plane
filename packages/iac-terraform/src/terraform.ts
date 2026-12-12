// Terraform / OpenTofu IaC runner (spec 073, ADR-0061). It runs a configured binary (`terraform` or
// `tofu`, or a path to one) as an argument vector, with no shell, in the workspace's directory:
//
//   <binary> plan -input=false -no-color -lock=false -refresh-only -detailed-exitcode -json
//
// Exit 0 is in sync, 2 is drift, anything else is a failed check. It reuses the spec 058 exec core
// (deploy-exec) for the process group, the deadline and the environment allowlist (spec 073 D1).
// The JSON lines are read for `resource_drift` entries and reduced to a resource address, an
// action and attribute NAMES. Values (`before`, `after`, anything else) are dropped here and never
// cross the port; a stderr line is never kept. There is no apply: the only subcommand is `plan`.
import { stat } from "node:fs/promises";
import {
  createDeployRedactor,
  IAC_SENSITIVE_ATTRIBUTE,
  type IacErrorWord,
  type IacResourceDrift,
  type IacRunnerDescription,
  type IacRunnerPort,
  type IacWorkspaceFinding,
  PortError,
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
  /** Longest a check may run. Default 300. */
  readonly timeoutSec?: number;
}

export interface TerraformRunnerConfig {
  /** The runner id from configuration. */
  readonly id: string;
  readonly workspaces: readonly TerraformWorkspaceConfig[];
  /** Where the allowlisted values come from. Default `process.env`; tests inject their own. */
  readonly envSource?: Readonly<Record<string, string | undefined>>;
}

export const TERRAFORM_DEFAULT_TIMEOUT_SEC = 300;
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

  return {
    describe(): IacRunnerDescription {
      return {
        id: cfg.id,
        kind: "terraform",
        workspaces: cfg.workspaces.map((w) => ({ id: w.id, adapter: "terraform" })),
      };
    },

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
