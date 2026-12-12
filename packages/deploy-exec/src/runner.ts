// The shared body of the exec runners (spec 058): one place that builds the environment, runs the
// argument vector, redacts, orders events and decides the outcome. The runners (ansible, compose,
// script) differ only in the argument vector they build, the previews they offer and how they read
// a line.
import {
  createDeployRedactor,
  DEPLOY_PREVIEW_MAX_BYTES,
  type DeployPreview,
  type DeployPreviewKind,
  type DeployRequest,
  type DeployResult,
  type DeployRunnerPort,
  PortError,
  type RunnerEvent,
  type RunnerEventSink,
} from "@infra-plane/core";
import type { Classifier } from "./events.js";
import { buildEnv, displayCommand, runArgv } from "./exec.js";

export type RunMode = "deploy" | "check-diff" | "dry-run";

/** Settings every exec runner shares. */
export interface ExecCommon {
  readonly id: string;
  /** Names of the environment variables the child may see (plus PATH). Their values are redacted. */
  readonly env?: readonly string[];
  /** Env var names holding tokens; allowed like `env`. */
  readonly tokenEnv?: readonly string[];
  /** Regular expression sources whose matches are redacted. */
  readonly redact?: readonly string[];
  /** Longest a deploy may run. Default 900 (15 minutes). */
  readonly deadlineSec?: number;
  readonly cwd?: string;
  /** Where the allowlisted values come from. Default `process.env`; tests inject their own. */
  readonly envSource?: Readonly<Record<string, string | undefined>>;
}

export interface ExecRunnerSpec extends ExecCommon {
  readonly kind: string;
  readonly previews: readonly DeployPreviewKind[];
  /** The argument vector of a mode; throws PortError Invalid for a value it cannot use. */
  readonly argvFor: (req: DeployRequest, mode: RunMode) => string[];
  readonly classify: Classifier;
  /** Fixed environment entries (for example a callback setting), not redacted. */
  readonly envExtra?: Readonly<Record<string, string>>;
}

const DEFAULT_DEADLINE_SEC = 900;

export const createExecRunner = (spec: ExecRunnerSpec): DeployRunnerPort => {
  const source = (): Readonly<Record<string, string | undefined>> => spec.envSource ?? process.env;
  const allow = [...(spec.env ?? []), ...(spec.tokenEnv ?? [])];
  const redactorFor = (values: readonly string[]) =>
    createDeployRedactor({ patterns: spec.redact ?? [], values });
  // Fails at construction when a pattern is not a regular expression.
  redactorFor([]);

  const prepare = (deadline: Date) => {
    if (deadline.getTime() <= Date.now()) {
      throw new PortError("Unreachable", `${spec.id} was called past its deadline`);
    }
    const { env, secretValues } = buildEnv(allow, spec.envExtra ?? {}, source());
    const own = new Date(Date.now() + (spec.deadlineSec ?? DEFAULT_DEADLINE_SEC) * 1000);
    return {
      env,
      redact: redactorFor(secretValues),
      deadline: own.getTime() < deadline.getTime() ? own : deadline,
    };
  };

  const why = (
    r: {
      startError: string | null;
      timedOut: boolean;
      exitCode: number | null;
      signal: string | null;
    },
    sec: number,
  ): string =>
    r.startError !== null
      ? `could not start the command: ${r.startError}`
      : r.timedOut
        ? `ran past its deadline (${sec} s) and was stopped`
        : r.exitCode !== null
          ? `exited with code ${r.exitCode}`
          : `was ended by signal ${r.signal ?? "unknown"}`;

  return {
    describe: () => ({ id: spec.id, kind: spec.kind, previews: [...spec.previews] }),

    commandLine(req) {
      const { env, redact } = prepare(new Date(Date.now() + 1000));
      void env;
      return redact(displayCommand(spec.argvFor(req, "deploy")));
    },

    async preview(req, kind, deadline): Promise<DeployPreview> {
      const p = prepare(deadline);
      if (kind === "compose-diff" || !spec.previews.includes(kind)) {
        throw new PortError("Unsupported", `${spec.id} offers no ${kind} preview of its own`);
      }
      const argv = spec.argvFor(req, kind as RunMode);
      const lines: string[] = [];
      let bytes = 0;
      let truncated = false;
      const r = await runArgv({
        argv,
        env: p.env,
        deadline: p.deadline,
        ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
        onLine: (line) => {
          const t = p.redact(line);
          if (bytes + t.length + 1 > DEPLOY_PREVIEW_MAX_BYTES) {
            truncated = true;
            return;
          }
          bytes += t.length + 1;
          lines.push(t);
        },
      });
      if (r.startError !== null || r.timedOut || r.exitCode !== 0) {
        const tail = lines.slice(-5).join(" | ");
        return {
          kind,
          ok: false,
          text: "",
          error: p
            .redact(
              `${kind} ${why(r, spec.deadlineSec ?? DEFAULT_DEADLINE_SEC)}${tail ? `: ${tail}` : ""}`,
            )
            .slice(0, 1000),
          truncated: false,
        };
      }
      return { kind, ok: true, text: lines.join("\n"), error: null, truncated };
    },

    async deploy(req, onEvent: RunnerEventSink, deadline): Promise<DeployResult> {
      const p = prepare(deadline);
      const argv = spec.argvFor(req, "deploy");
      let seq = 0;
      let lastStructured: RunnerEvent["kind"] | null = null;
      const r = await runArgv({
        argv,
        env: p.env,
        deadline: p.deadline,
        ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
        onLine: async (line) => {
          const c = spec.classify(line);
          if (c.kind !== "line") lastStructured = c.kind;
          await onEvent({
            seq: seq++,
            at: new Date().toISOString(),
            kind: c.kind,
            text: p.redact(c.text),
          });
        },
      });
      const sec = spec.deadlineSec ?? DEFAULT_DEADLINE_SEC;
      const ok =
        r.startError === null && !r.timedOut && r.exitCode === 0 && lastStructured !== "failed";
      return {
        outcome: ok ? "succeeded" : "failed",
        message: p.redact(
          ok
            ? `${req.kind === "rollback" ? "rolled back" : "deployed"} ${req.stack} at ${req.revision}`
            : r.exitCode === 0 && r.startError === null && !r.timedOut
              ? `${spec.id} finished with a failed task as its last result`
              : `${spec.id} ${why(r, sec)}`,
        ),
        exitCode: r.exitCode,
        timedOut: r.timedOut,
      };
    },
  };
};
