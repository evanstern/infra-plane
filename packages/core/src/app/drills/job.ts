// The drill.propose job kind (spec 049 D6, record): for each declared subject whose Backup flag is
// unproven or proof-stale and that has no drill plan pending, approved or applying, it proposes one
// `drill.run` plan as the system actor. It never approves and never applies: the operator does, on
// the plan page. A subject the gate refuses (no restorable backup, pool full) is skipped and named
// with the refusal's code word. The summary and rows hold subject keys and words only.
import { z } from "zod";
import { isGateError } from "../../domain/plan.js";
import type { BackupService } from "../backups.js";
import type { Gate } from "../gate.js";
import { defineJob, type JobKind, type JobRow } from "../scheduler/job-types.js";
import type { DrillService } from "./service.js";

export const DRILL_PROPOSE_JOB_ID = "drill.propose";

export interface DrillProposeOptions {
  readonly gate: Pick<Gate, "planChange" | "listPlans">;
  readonly backups: Pick<BackupService, "state">;
  readonly drills: Pick<DrillService, "declared">;
}

const OPEN = new Set(["pending", "approved", "applying"]);

export const createDrillProposeJob = (opts: DrillProposeOptions): JobKind =>
  defineJob({
    id: DRILL_PROPOSE_JOB_ID,
    title: "Propose restore drills",
    input: z.object({}).strict(),
    effect: "record",
    async run() {
      const declared = opts.drills.declared();
      if (declared.length === 0) {
        return { outcome: "succeeded", summary: "no subjects declared for drills" };
      }
      const states = new Map(opts.backups.state().subjects.map((s) => [s.subject.key, s]));
      const rows: JobRow[] = [];
      const proposed: string[] = [];
      const skipped: string[] = [];
      const skip = (subject: string, why: string): void => {
        rows.push({ subject, result: "skipped", detail: why });
        skipped.push(`${subject} (${why})`);
      };
      for (const d of declared) {
        const state = states.get(d.subject as never);
        if (!state) {
          skip(d.subject, "not a known subject");
          continue;
        }
        if (!state.flags.some((f) => f === "unproven" || f === "proof-stale")) {
          skip(d.subject, "proof is current");
          continue;
        }
        const service = d.subject.startsWith("service:");
        const vmid = service ? 0 : Number(d.subject.slice("vm:".length));
        if (!service && (!Number.isInteger(vmid) || vmid < 1)) {
          skip(d.subject, "not a VM");
          continue;
        }
        const plans = service
          ? await opts.gate.listPlans({}, { limit: 200 })
          : await opts.gate.listPlans({ vmid }, { limit: 100 });
        if (
          plans.items.some(
            (p) =>
              p.action === "drill.run" &&
              OPEN.has(p.status) &&
              (!service || p.params.subject === d.subject),
          )
        ) {
          skip(d.subject, "a drill plan is already open");
          continue;
        }
        try {
          await opts.gate.planChange(
            { actor: { kind: "system" }, surface: "system" },
            service
              ? { action: "drill.run", params: { subject: d.subject } }
              : { action: "drill.run", vmid },
          );
          rows.push({ subject: d.subject, result: "proposed", detail: null });
          proposed.push(d.subject);
        } catch (err) {
          if (!isGateError(err)) throw err;
          skip(d.subject, `refused: ${err.code}`);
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
