// Sandbox checks (spec 181 D7, D8, ADR-0136): before a plan that changes configuration files is
// offered, the gate may ask the sandbox service to run each recipe that applies to the plan's
// family on the plan's files, and keeps the result as a `sandbox-check` preview with structured
// evidence. A sandbox that cannot open gives a failed preview, never a failed plan; a failed check
// is shown as a warning and does not block approval (ADR-0136 decision 6). The files are
// redacted of secret assignments before they are put in: a sandbox holds no credentials.
import type {
  DeployPreview,
  SandboxCheckEvidence,
  SandboxCheckFamily,
  SandboxRecipe,
} from "@infra-plane/contracts";
import { redactSecretAssignments } from "../../domain/deploy-redact.js";
import { isGateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import type { SandboxExecOutcome, SandboxService } from "./service.js";

export interface SandboxFile {
  readonly path: string;
  readonly content: string;
}

/** What a gate family hands over: the plan's files, as the source declares them or the app rendered them. */
export interface SandboxCheckSubject {
  readonly family: SandboxCheckFamily;
  /** For a stack: the runner kind that serves it. */
  readonly runner?: string;
  /** For the sandbox's label and the audit: `<host>/<stack>`, a workspace, a proxy. */
  readonly name: string;
  readonly planId?: string | null;
  readonly declared: readonly SandboxFile[];
  readonly rendered: readonly SandboxFile[];
}

export interface SandboxChecks {
  /** True when a recipe applies, so a family only reads its files when they will be used. */
  applies(family: SandboxCheckFamily, runner?: string): boolean;
  /**
   * Runs every recipe that applies and returns one `sandbox-check` preview each. Never throws.
   * `timeoutMs` bounds all recipes together, like the other previews.
   */
  run(subject: SandboxCheckSubject, timeoutMs?: number): Promise<DeployPreview[]>;
}

export interface SandboxChecksOptions {
  readonly service: Pick<SandboxService, "open" | "exec" | "putFile" | "close" | "adapter">;
  readonly recipes: readonly SandboxRecipe[];
  readonly execTimeoutSec: number;
  readonly clock: () => Date;
}

const ERROR_MAX = 1000;
const SAFE_REL = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\0]+$/;

const matches = (r: SandboxRecipe, family: SandboxCheckFamily, runner?: string): boolean =>
  r.applies.family === family &&
  (r.applies.runner === undefined || (runner !== undefined && r.applies.runner === runner));

const failed = (error: string): DeployPreview => ({
  kind: "sandbox-check",
  ok: false,
  text: "",
  error: redactSecrets(error).slice(0, ERROR_MAX),
  truncated: false,
});

export const createSandboxChecks = (o: SandboxChecksOptions): SandboxChecks => {
  const system = { kind: "system" } as const;

  const runRecipe = async (
    r: SandboxRecipe,
    subject: SandboxCheckSubject,
    deadline: number,
  ): Promise<DeployPreview> => {
    const files = r.files === "declared" ? subject.declared : subject.rendered;
    if (files.length === 0) {
      return failed(`check ${r.id}: the plan has no ${r.files} files to check`);
    }
    for (const f of files) {
      if (!SAFE_REL.test(f.path)) {
        return failed(
          `check ${r.id}: the file path ${f.path.slice(0, 80)} is not a plain relative path`,
        );
      }
    }
    let id: string;
    try {
      id = (
        await o.service.open(system, {
          purpose: `check ${r.id} for ${subject.name}`.slice(0, 200),
          image: r.image,
          planId: subject.planId ?? null,
        })
      ).id;
    } catch (e) {
      return failed(
        `check ${r.id}: the sandbox could not be opened (${isGateError(e) ? e.code : "error"})`,
      );
    }
    try {
      const base = r.workdir.endsWith("/") ? r.workdir.slice(0, -1) : r.workdir;
      for (const f of files) {
        await o.service.putFile(
          system,
          id,
          `${base}/${f.path}`,
          new TextEncoder().encode(redactSecretAssignments(f.content)),
        );
      }
      const steps = [r.argv, ...(r.then ?? [])];
      const pass = new Set(r.passExitCodes ?? [0]);
      let last: SandboxExecOutcome | null = null;
      let passed = true;
      for (const argv of steps) {
        const left = Math.floor((deadline - o.clock().getTime()) / 1000);
        if (left < 1) return failed(`check ${r.id}: did not finish in time`);
        last = await o.service.exec(system, id, {
          argv,
          cwd: base,
          timeoutSec: Math.min(r.timeoutSec ?? o.execTimeoutSec, left),
        });
        if (last.timedOut || !pass.has(last.exitCode)) {
          passed = false;
          break;
        }
      }
      if (last === null) return failed(`check ${r.id}: nothing to run`);
      const evidence: SandboxCheckEvidence = {
        kind: "sandbox-check",
        recipe: r.id,
        passed,
        exitCode: last.timedOut ? null : last.exitCode,
        excerpt: last.excerpt,
        sandboxKind: o.service.adapter,
        ranAt: o.clock().toISOString(),
        ...(last.guard ? { guard: last.guard } : {}),
      };
      return {
        kind: "sandbox-check",
        ok: true,
        text: last.excerpt,
        error: null,
        truncated: last.truncated,
        sandbox: evidence,
      };
    } catch (e) {
      return failed(`check ${r.id}: the sandbox failed (${isGateError(e) ? e.code : "error"})`);
    } finally {
      await o.service.close(system, id).catch(() => undefined);
    }
  };

  return {
    applies: (family, runner) => o.recipes.some((r) => matches(r, family, runner)),
    async run(subject, timeoutMs = 60_000) {
      const deadline = o.clock().getTime() + timeoutMs;
      const out: DeployPreview[] = [];
      for (const r of o.recipes) {
        if (!matches(r, subject.family, subject.runner)) continue;
        out.push(await runRecipe(r, subject, deadline));
      }
      return out;
    },
  };
};
