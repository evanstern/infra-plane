// The host-command family (spec 119, ADR-0075): `host.command` runs one shell command on a host,
// as its runbook account, after an operator approved the plan that shows the exact text. It is the
// narrow exception to ADR-0042's "no arbitrary command" rule: a separate port (HostCommandPort), a
// separate account, reachable only from an operator's runbook run. Plan time checks that the host
// has a runbook account and stores the host, account, timeout and exact text as a preview; the
// fingerprint holds a hash of the text, so a changed plan is drift. Apply runs the command once
// through the port; a non-zero exit fails the step, a lost link leaves it `unknown`. The output is
// scrubbed and capped and stored on its own record (`host-command-run`, keyed by the plan id), so
// neither the plan nor the audit entry carries it; the runbook run reads it back.
import { createHash } from "node:crypto";
import {
  type DeployPreview,
  HOST_COMMAND_MAX_CHARS,
  HOST_COMMAND_OUTPUT_MAX,
  HOST_ENTITY_PATTERN,
  type HostCommandParams,
  type HostCommandRunView,
  hostCommandParamsSchema,
} from "@infra-plane/contracts";
import {
  type HostCommandFingerprint,
  hostCommandDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import { redactOutput } from "../domain/output-redact.js";
import {
  GateError,
  type HostCommandPlanTarget,
  isHostCommandTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { type HostCommandPort, isHostCommandError } from "../ports/host-command.js";
import type { StoredRecord } from "../ports/record-store.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { storeResultLine } from "./gate-family.js";

/** What the family needs: the port. Absent, `host.command` is refused as unsupported. */
export interface HostCommandGateOptions {
  readonly port: HostCommandPort;
}

/** The record type and shape of a command's stored result. */
export interface HostCommandRunRecord extends StoredRecord, HostCommandRunView {}

/** Words that mean the command did not start: the step is `failed`, not `unknown`. */
const DEFINITE: ReadonlySet<string> = new Set(["unauthorized", "host-key-mismatch", "unsupported"]);

const counterRef = (entity: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:host-command:${encodeURIComponent(entity)}`,
  target: { kind: "host-command", entity },
});

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

export const SETUP_HINT =
  "add a runbook account to its entry in the app (Settings, Host access) or in the hygiene hosts file (docs/host-hygiene.md)";

export const createHostCommandFamily = (
  kit: GateKit,
  opts: HostCommandGateOptions,
): ActionFamily => {
  const { port } = opts;

  const targetOf = (plan: PlanRecord): HostCommandPlanTarget => {
    if (!isHostCommandTarget(plan.target)) throw new Error(`plan ${plan.id} is not a command plan`);
    return plan.target;
  };

  const paramsOf = (plan: PlanRecord): HostCommandParams => {
    const parsed = hostCommandParamsSchema.safeParse(plan.params);
    if (!parsed.success) throw new Error(`plan ${plan.id} has no command`);
    return parsed.data;
  };

  const accountOf = async (entity: string): Promise<string | null> => {
    await port.refresh?.();
    return port.targets().find((t) => t.entity === entity)?.account ?? null;
  };

  const previewText = (
    entity: string,
    account: string,
    timeoutSec: number,
    command: string,
  ): string =>
    [
      `host: ${entity}`,
      `account: ${account}`,
      `timeout: ${timeoutSec} s`,
      "command (run by /bin/sh -c):",
      command,
    ].join("\n");

  const finish = async (
    plan: PlanRecord,
    step: PlanStep,
    status: PlanStep["status"],
    message: string,
  ): Promise<PlanStep["status"]> => {
    // The message becomes the plan's outcome and the audit entry's reason: no output in it.
    const line = redactSecrets(message).slice(0, 500);
    await storeResultLine(kit, plan, step, `host-command:${plan.id}`, line);
    await kit.setStep(plan.id, step.index, {
      status,
      taskRef: `host-command:${plan.id}`,
      endedAt: kit.iso(),
      message: line,
    });
    return status;
  };

  const saveRun = async (plan: PlanRecord, body: Omit<HostCommandRunView, "planId">) => {
    const rec: HostCommandRunRecord = {
      id: plan.id,
      version: 1,
      createdAt: kit.clock(),
      planId: plan.id,
      ...body,
    };
    try {
      await kit.store.put("host-command-run", rec);
    } catch {
      // A second write for the same plan is refused by the store; the first result stands.
    }
  };

  return {
    noun: "host",
    owns: (action) => action === "host.command",

    async plan(input: PlanInput): Promise<PlannedChange> {
      const entity = input.host;
      if (typeof entity !== "string" || !HOST_ENTITY_PATTERN.test(entity)) {
        throw new GateError("bad-input", "host must be vm:<vmid> or node:<name>");
      }
      const parsed = hostCommandParamsSchema.safeParse(input.params ?? {});
      if (!parsed.success) {
        throw new GateError(
          "bad-input",
          `host.command takes params command, timeoutSec, runId and stepIndex (${
            parsed.error.issues[0]?.message ?? "invalid"
          })`,
        );
      }
      const p = parsed.data;
      if (
        p.command.trim() === "" ||
        p.command.length > HOST_COMMAND_MAX_CHARS ||
        p.command.includes("\0")
      ) {
        throw new GateError(
          "bad-input",
          `the command must be text of at most ${HOST_COMMAND_MAX_CHARS} characters`,
        );
      }
      const account = await accountOf(entity);
      if (account === null) {
        throw new GateError("unsupported", `no runbook account on ${entity}: ${SETUP_HINT}`);
      }
      const vmid = entity.startsWith("vm:") ? Number(entity.slice(3)) : null;
      const counter = await kit.ensureCounter(counterRef(entity));
      const text = previewText(entity, account, p.timeoutSec, p.command);
      const preview: DeployPreview = {
        kind: "host-command",
        ok: true,
        text,
        error: null,
        truncated: false,
      };
      return {
        target: {
          kind: "host-command",
          entity,
          account,
          runId: p.runId,
          stepIndex: p.stepIndex,
          name: entity,
          vmid,
        },
        vmid,
        params: { ...p },
        steps: [
          newStep(0, "host.command", {
            entity,
            account,
            timeoutSec: p.timeoutSec,
            commandSha256: sha(p.command),
          }),
        ],
        fingerprint: {
          commandSha256: sha(p.command),
          timeoutSec: p.timeoutSec,
          account,
          accountPresent: true,
          targetCounter: counter,
        },
        destructive: false,
        brief: {
          title: `Run a command on ${entity}`,
          sentence: `Runs one command on ${entity} as the account ${account}, as a step of a runbook.`,
          facts: [
            { label: "Host", value: entity },
            { label: "Runs as", value: account },
            {
              label: "Command",
              value: "The text under Exactly what will run",
              detail: redactSecrets(p.command.split("\n")[0] ?? "").slice(0, 120),
            },
            { label: "Time limit", value: `${p.timeoutSec} s` },
            { label: "Cannot be undone", value: "No snapshot is taken first" },
          ],
        },
        expectedResult:
          `The command shown runs once on ${entity} as the account ${account}, with a timeout of ${p.timeoutSec} seconds. ` +
          "Its exit code and output are recorded on the runbook run. infra-plane cannot undo what the command does, and takes no snapshot first.",
        previews: [preview],
      };
    },

    counterOf(plan) {
      return counterRef(targetOf(plan).entity);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const planned = plan.fingerprint as HostCommandFingerprint;
      let account: string | null = null;
      try {
        account = await accountOf(t.entity);
      } catch {
        account = null;
      }
      return {
        commandSha256: sha(paramsOf(plan).command),
        timeoutSec: paramsOf(plan).timeoutSec,
        account: account ?? planned.account,
        accountPresent: account !== null,
        targetCounter: await kit.readCounter(counterRef(t.entity)),
      };
    },

    driftFields: (planned, current) =>
      hostCommandDriftFields(
        planned as HostCommandFingerprint,
        current as HostCommandFingerprint | null,
      ),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const p = paramsOf(plan);
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      const deadline = new Date(kit.clock().getTime() + p.timeoutSec * 1000);
      try {
        const res = await port.run(
          { entity: t.entity },
          { command: p.command, timeoutMs: p.timeoutSec * 1000 },
          deadline,
        );
        const stdout = redactOutput(res.stdout).slice(0, HOST_COMMAND_OUTPUT_MAX);
        const stderr = redactOutput(res.stderr).slice(0, HOST_COMMAND_OUTPUT_MAX);
        await saveRun(plan, {
          entity: t.entity,
          account: t.account,
          exitCode: res.exitCode,
          durationMs: res.durationMs,
          stdout,
          stderr,
          truncated: res.truncated,
          error: null,
          errorMessage: null,
        });
        return finish(
          plan,
          step,
          res.exitCode === 0 ? "succeeded" : "failed",
          `exit code ${res.exitCode} after ${res.durationMs} ms`,
        );
      } catch (e) {
        const word = isHostCommandError(e) ? e.word : null;
        const detail = isHostCommandError(e)
          ? redactSecrets(e.message).slice(0, 300)
          : kit.errText(e);
        await saveRun(plan, {
          entity: t.entity,
          account: t.account,
          exitCode: null,
          durationMs: null,
          stdout: "",
          stderr: "",
          truncated: false,
          error: word ?? "unreachable",
          errorMessage: detail,
        });
        if (word !== null && DEFINITE.has(word)) {
          return finish(plan, step, "failed", `the command did not run (${word}): ${detail}`);
        }
        return finish(
          plan,
          step,
          "unknown",
          `the command did not report a result (${word ?? "error"}): ${detail}. It may have run; check the host before planning again.`,
        );
      }
    },
  };
};
