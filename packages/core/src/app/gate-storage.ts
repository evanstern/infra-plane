// The storage action family (spec 060, FR-005): `storage.remount` of one declared client mount.
// Plan time checks the params, the declaration and the probe's capability, and reads the mount
// once (the fingerprint); apply re-reads it for drift (host, mount point, share, source, counter;
// never state), asks the probe to remount, probes again, and succeeds only when the mount reads
// ok. The remount is the feature's only write and it runs only through this gate (ADR-0032).
import { remountParamsSchema } from "@infra-plane/contracts";
import {
  captureMountFingerprint,
  type MountFingerprint,
  mountDriftFields,
  type PlanFingerprint,
} from "../domain/fingerprint.js";
import {
  GateError,
  isMountTarget,
  type MountPlanTarget,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type { ProbedMount } from "../ports/mount-probe.js";
import {
  type ActionFamily,
  type GateKit,
  type PlanInput,
  type PlannedChange,
  storeResultLine,
  type TargetCounterRef,
} from "./gate-family.js";
import type { StorageService } from "./storage/service.js";

/** What the family needs of the storage service. */
export type StorageRemounts = Pick<StorageService, "remountTarget" | "reprobe">;

/** Probe refusals that certainly mean the remount did not run; anything else may have landed. */
const DEFINITE_FAILURES = new Set(["Forbidden", "Invalid", "NotFound", "Unsupported"]);

const TIMED_OUT = Symbol("timed out");

const counterRef = (host: string, mountPoint: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:mount:${encodeURIComponent(host)}:${encodeURIComponent(mountPoint)}`,
  target: { kind: "mount", host, mountPoint },
});

export const createStorageFamily = (
  kit: GateKit,
  storage: StorageRemounts | undefined,
): ActionFamily => {
  const need = (): StorageRemounts => {
    if (!storage) throw new GateError("unsupported", "no storage is configured");
    return storage;
  };

  /** One fresh read of the mount; an unreadable host is a gate refusal. */
  const read = async (
    s: StorageRemounts,
    host: string,
    mountPoint: string,
  ): Promise<ProbedMount> => {
    let probed: ProbedMount | null;
    try {
      probed = await s.reprobe(host, mountPoint);
    } catch (e) {
      if (isPortError(e, "Unreachable")) {
        throw new GateError("unreachable", `${host} cannot be probed; try again`);
      }
      if (isPortError(e)) {
        throw new GateError("precheck-failed", `${host} cannot be probed: ${kit.errText(e)}`);
      }
      throw e;
    }
    if (!probed || probed.state === "unreachable") {
      throw new GateError("unreachable", `${host} cannot be probed; try again`);
    }
    return probed;
  };

  const targetOf = (plan: PlanRecord): MountPlanTarget => {
    if (!isMountTarget(plan.target)) throw new Error(`plan ${plan.id} is not a mount plan`);
    return plan.target;
  };

  return {
    noun: "mount",
    owns: (action) => action === "storage.remount",

    async plan(input: PlanInput): Promise<PlannedChange> {
      const s = need();
      if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
        throw new GateError(
          "bad-input",
          "storage.remount takes host, mountPoint and share in params",
        );
      }
      const parsed = remountParamsSchema.safeParse(input.params ?? {});
      if (!parsed.success) {
        throw new GateError("bad-input", "params must be { host, mountPoint, share }");
      }
      const { host, mountPoint, share } = parsed.data;
      const declared = s.remountTarget(host, mountPoint);
      if (!declared) {
        throw new GateError("not-found", `no declared mount ${mountPoint} on ${host}`);
      }
      if (declared.mount.share !== share) {
        throw new GateError(
          "bad-input",
          `${mountPoint} on ${host} is a mount of ${declared.mount.share}`,
        );
      }
      if (!declared.probe.capabilities().remount) {
        throw new GateError(
          "storage.no_remount",
          `the ${declared.probe.kind} mount probe ${declared.probe.name} cannot remount`,
        );
      }
      const probed = await read(s, host, mountPoint);
      const counter = await kit.ensureCounter(counterRef(host, mountPoint));
      const vmid = declared.mount.vm ?? null;
      return {
        target: {
          kind: "mount",
          host,
          mountPoint,
          share,
          name: `${host}:${mountPoint}`,
          vmid,
        },
        vmid,
        params: { host, mountPoint, share },
        steps: [newStep(0, "storage.remount", { host, mountPoint, share })],
        fingerprint: captureMountFingerprint({ host, mountPoint, share }, probed, counter),
        destructive: false,
        brief: {
          title: `Remount ${mountPoint} on ${host}`,
          sentence: `Unmounts ${mountPoint} on ${host} and mounts it again, then probes it to see that it reads ok.`,
          facts: [
            { label: "Mount", value: mountPoint, detail: `Share ${share}` },
            { label: "On", value: host },
            { label: "Now", value: `It reads ${probed.state}` },
            {
              label: "Risk",
              value: "Processes holding files open on it may see errors for a moment",
            },
            { label: "Done when", value: "The mount reads ok afterwards" },
          ],
        },
        expectedResult:
          `Mount ${mountPoint} on ${host} (share ${share}) is unmounted lazily and mounted again ` +
          `through the ${declared.probe.name} mount probe (storage.remount). Processes holding files ` +
          `open on it may see errors while it is remounted. The mount is probed again afterwards; ` +
          `the plan succeeds only if it reads ok.`,
      };
    },

    counterOf(plan) {
      const t = targetOf(plan);
      return counterRef(t.host, t.mountPoint);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      const s = need();
      const declared = s.remountTarget(t.host, t.mountPoint);
      if (!declared) return null;
      const probed = await read(s, t.host, t.mountPoint);
      return captureMountFingerprint(
        { host: t.host, mountPoint: t.mountPoint, share: declared.mount.share },
        probed,
        await kit.readCounter(counterRef(t.host, t.mountPoint)),
      );
    },

    driftFields: (planned, current) =>
      mountDriftFields(planned as MountFingerprint, current as MountFingerprint | null),

    async runStep(plan, step: PlanStep) {
      const t = targetOf(plan);
      const what = `${t.mountPoint} on ${t.host}`;
      const taskRef = `mount:${t.host}:${t.mountPoint}`;
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });

      const finish = async (
        status: PlanStep["status"],
        text: string,
      ): Promise<PlanStep["status"]> => {
        const line = redactSecrets(text).slice(0, 500);
        await storeResultLine(kit, plan, step, taskRef, line);
        await kit.setStep(plan.id, step.index, {
          status,
          taskRef,
          endedAt: kit.iso(),
          message: line,
        });
        return status;
      };

      const declared = storage?.remountTarget(t.host, t.mountPoint) ?? null;
      if (!storage || !declared)
        return finish("failed", `remount did not run: ${what} is no longer declared`);
      const call = declared.probe.remount(
        t.host,
        t.mountPoint,
        new Date(kit.clock().getTime() + declared.timeoutMs * 2),
      );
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
        if (done === TIMED_OUT)
          return finish("unknown", `remount of ${what} did not finish in time`);
      } catch (e) {
        // A refusal means it did not run; a timeout or lost connection means it may have.
        const status = isPortError(e) && DEFINITE_FAILURES.has(e.code) ? "failed" : "unknown";
        return finish(status, `remount of ${what} failed: ${kit.errText(e)}`);
      } finally {
        clearTimeout(timer);
      }

      let after: ProbedMount | null;
      try {
        after = await storage.reprobe(t.host, t.mountPoint);
      } catch (e) {
        return finish(
          "unknown",
          `remounted ${what}, but the re-probe could not read the host: ${kit.errText(e)}`,
        );
      }
      if (after?.state === "ok") {
        return finish("succeeded", `remounted ${what} (share ${t.share}); the mount reads ok`);
      }
      return finish(
        "failed",
        `remount of ${what} ran, but the mount reads ${after?.state ?? "unknown"}`,
      );
    },
  };
};
