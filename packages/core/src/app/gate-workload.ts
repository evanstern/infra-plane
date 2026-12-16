// The workload action family (spec 044, research R4): restart and stop of one workload through
// the workload-runtime port. Plan time locates the workload and checks capability and state;
// apply re-reads it for drift (id, image, counter; never state) and runs one synchronous step.
// The step's log is one redacted line with the result, stored like a hypervisor task log.
import {
  captureWorkloadFingerprint,
  type PlanFingerprint,
  type WorkloadFingerprint,
  workloadDriftFields,
} from "../domain/fingerprint.js";
import {
  GateError,
  isWorkloadTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
  type WorkloadPlanTarget,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type { Workload, WorkloadRuntimePort } from "../ports/workload-runtime.js";
import {
  type ActionFamily,
  type GateKit,
  type PlanInput,
  type PlannedChange,
  storeResultLine,
  type TargetCounterRef,
  timeoutParam,
} from "./gate-family.js";

type Runtimes = ReadonlyMap<
  string,
  { readonly port: WorkloadRuntimePort; readonly vmid: number | null }
>;

/** Runtime refusals that certainly mean the action did not run; anything else may have landed. */
const DEFINITE_FAILURES = new Set(["Conflict", "Forbidden", "Invalid", "NotFound", "Unsupported"]);

const counterRef = (host: string, workloadId: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:workload:${encodeURIComponent(host)}:${encodeURIComponent(workloadId)}`,
  target: { kind: "workload", host, workloadId },
});

const TIMED_OUT = Symbol("timed out");

export const createWorkloadFamily = (kit: GateKit, runtimes: Runtimes): ActionFamily => {
  const entryOf = (host: string) => {
    const entry = runtimes.get(host);
    if (!entry) throw new GateError("runtime.host_not_found", `no runtime host named ${host}`);
    return entry;
  };

  /** Reads one workload; Unreachable and absence become gate refusals. */
  const read = async (port: WorkloadRuntimePort, id: string): Promise<Workload | null> => {
    try {
      return await port.getWorkload(id);
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("runtime.unreachable", "runtime host unreachable; try again");
      }
      if (isPortError(e, "NotFound")) return null;
      throw e;
    }
  };

  const targetOf = (plan: PlanRecord): WorkloadPlanTarget => {
    if (!isWorkloadTarget(plan.target)) throw new Error(`plan ${plan.id} is not a workload plan`);
    return plan.target;
  };

  const verb = (action: PlanStep["kind"]): "restart" | "stop" =>
    action === "workload.stop" ? "stop" : "restart";

  return {
    noun: "workload",
    owns: (action) => action === "workload.restart" || action === "workload.stop",

    async plan(input: PlanInput): Promise<PlannedChange> {
      const action = input.action;
      const host = input.host;
      const workloadId = input.workloadId;
      if (typeof host !== "string" || host.length === 0) {
        throw new GateError("bad-input", "host must be the name of a runtime host");
      }
      if (typeof workloadId !== "string" || workloadId.length === 0) {
        throw new GateError("bad-input", "workloadId must be a non-empty string");
      }
      const params = timeoutParam(input.params ?? {});
      const entry = entryOf(host);
      const caps = entry.port.capabilities();
      const op = verb(action);
      if (!caps[op]) {
        throw new GateError(
          "runtime.unsupported",
          `${action} is not supported by the ${entry.port.kind} runtime on ${host}`,
        );
      }
      const w = await read(entry.port, workloadId);
      if (!w) {
        throw new GateError("runtime.workload_not_found", `no workload ${workloadId} on ${host}`);
      }
      if (op === "stop" && w.state !== "running") {
        throw new GateError(
          "precheck-failed",
          `workload ${w.name} is not running (state ${w.state}); there is nothing to stop`,
        );
      }
      const counter = await kit.ensureCounter(counterRef(host, workloadId));
      const expectedResult =
        op === "restart"
          ? `Workload ${w.name} on ${host} is restarted and will be running again. Its processes restart; connections to it drop.`
          : `Workload ${w.name} on ${host} is stopped and stays stopped until someone starts it again; infra-plane cannot start it.`;
      return {
        target: {
          kind: "workload",
          host,
          stack: w.stack,
          workloadId: w.id,
          workloadName: w.name,
          vmid: entry.vmid,
        },
        vmid: entry.vmid,
        params,
        steps: [newStep(0, action, params)],
        fingerprint: captureWorkloadFingerprint(w, counter),
        destructive: op === "stop",
        expectedResult,
        brief:
          op === "restart"
            ? {
                title: `Restart ${w.name}`,
                sentence: `Restarts the workload ${w.name} on ${host}; its processes restart and connections to it drop.`,
                facts: [
                  { label: "Workload", value: w.name, detail: w.id },
                  { label: "Runs on", value: host },
                  { label: "Now", value: `It is ${w.state}` },
                  { label: "Afterwards", value: "Running again" },
                  { label: "Touches", value: "Only this workload" },
                ],
              }
            : {
                title: `Stop ${w.name}`,
                sentence: `Stops the workload ${w.name} on ${host}; it stays stopped until someone starts it again.`,
                facts: [
                  { label: "Workload", value: w.name, detail: w.id },
                  { label: "Runs on", value: host },
                  { label: "Now", value: `It is ${w.state}` },
                  { label: "Afterwards", value: "Stopped; infra-plane cannot start it again" },
                  { label: "Touches", value: "Only this workload" },
                ],
              },
      };
    },

    counterOf(plan) {
      const t = targetOf(plan);
      return counterRef(t.host, t.workloadId);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const entry = runtimes.get(t.host);
      if (!entry) return null;
      const w = await read(entry.port, t.workloadId);
      if (!w) return null;
      return captureWorkloadFingerprint(w, await kit.readCounter(counterRef(t.host, t.workloadId)));
    },

    driftFields: (planned, current) =>
      workloadDriftFields(planned as WorkloadFingerprint, current as WorkloadFingerprint | null),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const op = verb(step.kind);
      const entry = runtimes.get(t.host);
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });

      const finish = async (
        status: PlanStep["status"],
        text: string,
      ): Promise<PlanStep["status"]> => {
        const line = redactSecrets(text).slice(0, 500);
        const taskRef = `workload:${t.host}/${t.workloadId}`;
        await storeResultLine(kit, plan, step, taskRef, line);
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef,
          endedAt: kit.iso(),
          message: line,
        });
        return status;
      };

      if (!entry) return finish("failed", `${op} did not run: no runtime host named ${t.host}`);
      const p = step.params as { timeoutSec?: number };
      const opts = p.timeoutSec === undefined ? {} : { timeoutSec: p.timeoutSec };
      const call =
        op === "restart"
          ? entry.port.restart(t.workloadId, opts)
          : entry.port.stop(t.workloadId, opts);
      call.catch(() => undefined); // a late failure after a timeout is not an unhandled rejection
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const done = await Promise.race([
          call.then(() => undefined),
          new Promise<typeof TIMED_OUT>((resolve) => {
            timer = setTimeout(() => resolve(TIMED_OUT), kit.stepDeadlineMs);
            timer.unref?.();
          }),
        ]);
        if (done === TIMED_OUT) {
          return finish("unknown", `${op} of ${t.workloadName} did not finish in time`);
        }
      } catch (e) {
        // A refusal means it did not run; a timeout or lost connection means it may have.
        const status = isPortError(e) && DEFINITE_FAILURES.has(e.code) ? "failed" : "unknown";
        return finish(status, `${op} of ${t.workloadName} failed: ${kit.errText(e)}`);
      } finally {
        clearTimeout(timer);
      }
      return finish(
        "succeeded",
        `${op === "restart" ? "restarted" : "stopped"} workload ${t.workloadName} on ${t.host}`,
      );
    },
  };
};
