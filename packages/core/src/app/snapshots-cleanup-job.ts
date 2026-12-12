// The snapshots.propose-cleanup job kind (spec 050 D5, record): for each VM whose safety snapshots
// are past the keep rule and that has no snapshot.delete plan pending, approved or applying, it
// proposes one `snapshot.delete` plan as the system actor. It never approves and never applies: the
// operator does, on the plan page. Operator snapshots are never proposed. A VM the gate refuses is
// skipped and named with the refusal's code word. The summary and rows hold VM keys and words only.
import { z } from "zod";
import { isGateError } from "../domain/plan.js";
import { type KeepRule, safetyPastKeepRule } from "../domain/safety-snapshots.js";
import { isPortError } from "../ports/errors.js";
import type { HypervisorPort } from "../ports/hypervisor.js";
import type { Gate } from "./gate.js";
import { defineJob, type JobKind, type JobRow } from "./scheduler/job-types.js";

export const SNAPSHOTS_PROPOSE_CLEANUP_JOB_ID = "snapshots.propose-cleanup";

/** Most names one snapshot.delete plan holds; a VM with more is finished by the next run. */
const MAX_NAMES = 20;

export interface SnapshotsProposeCleanupOptions {
  readonly gate: Pick<Gate, "planChange" | "listPlans">;
  readonly hypervisor: Pick<HypervisorPort, "listVms" | "listSnapshots">;
  readonly rule: KeepRule;
}

const OPEN = new Set(["pending", "approved", "applying"]);

export const createSnapshotsProposeCleanupJob = (opts: SnapshotsProposeCleanupOptions): JobKind =>
  defineJob({
    id: SNAPSHOTS_PROPOSE_CLEANUP_JOB_ID,
    title: "Propose safety snapshot clean-up",
    input: z.object({}).strict(),
    effect: "record",
    async run(ctx) {
      const rows: JobRow[] = [];
      const proposed: string[] = [];
      const skipped: string[] = [];
      const skip = (subject: string, why: string): void => {
        rows.push({ subject, result: "skipped", detail: why });
        skipped.push(`${subject} (${why})`);
      };
      const vms = await opts.hypervisor.listVms();
      for (const vm of [...vms].sort((a, b) => a.ref.vmid - b.ref.vmid)) {
        const subject = `vm:${vm.ref.vmid}`;
        let names: string[];
        try {
          const snaps = await opts.hypervisor.listSnapshots(vm.ref);
          const past = safetyPastKeepRule(snaps, opts.rule, ctx.now);
          // Oldest first: the plan reads in the order the snapshots were taken.
          names = snaps
            .map((s, at) => ({ ...s, at }))
            .filter((s) => past.has(s.name))
            .sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime() || a.at - b.at)
            .map((s) => s.name);
        } catch (err) {
          if (!isPortError(err)) throw err;
          skip(subject, `unreadable: ${err.code}`);
          continue;
        }
        if (names.length === 0) continue;
        const plans = await opts.gate.listPlans({ vmid: vm.ref.vmid }, { limit: 100 });
        if (plans.items.some((p) => p.action === "snapshot.delete" && OPEN.has(p.status))) {
          skip(subject, "a snapshot delete plan is already open");
          continue;
        }
        try {
          await opts.gate.planChange(
            { actor: { kind: "system" }, surface: "system" },
            {
              action: "snapshot.delete",
              vmid: vm.ref.vmid,
              params: { names: names.slice(0, MAX_NAMES) },
            },
          );
          rows.push({ subject, result: "proposed", detail: null });
          proposed.push(subject);
        } catch (err) {
          if (!isGateError(err)) throw err;
          skip(subject, `refused: ${err.code}`);
        }
      }
      const list = (xs: string[]): string => (xs.length === 0 ? "none" : xs.join(", "));
      return {
        outcome: "succeeded",
        summary: `proposed ${proposed.length}: ${list(proposed)}; skipped ${skipped.length}: ${list(skipped)}`,
        rows,
      };
    },
  });
