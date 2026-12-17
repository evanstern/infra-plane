// The scheduled job (spec 177 D2): `retrospective.weekly` runs the retrospective miners the
// deployment enabled. Effect class `record`: it writes infra-plane's own run record and the
// proposals in it, never a change to anything else.
import { z } from "zod";
import { defineJob, type JobKind } from "../scheduler/job-types.js";
import type { RetroRunner } from "./runner.js";

export const RETRO_JOB_ID = "retrospective.weekly";

export const createRetrospectiveJob = (runner: Pick<RetroRunner, "run">): JobKind =>
  defineJob({
    id: RETRO_JOB_ID,
    title: "Weekly retrospective",
    input: z.object({}).strict(),
    effect: "record",
    async run() {
      const out = await runner.run({ kind: "system" }, "schedule");
      if (out.state === "disabled") {
        return { outcome: "succeeded", summary: "no retrospective miner is enabled" };
      }
      if (out.state === "busy") {
        return { outcome: "succeeded", summary: "a retrospective run is already going" };
      }
      if (out.state === "stopped") {
        return {
          outcome: "failed",
          summary: "the audit chain did not verify; nothing was proposed",
        };
      }
      const r = out.run;
      return {
        outcome: "succeeded",
        summary: `${r.proposals.length} proposals from ${r.rowsRead} audit rows`,
        rows: [
          { rows: r.rowsRead, found: r.found, proposed: r.proposals.length, deduped: r.deduped },
        ],
      };
    },
  });
