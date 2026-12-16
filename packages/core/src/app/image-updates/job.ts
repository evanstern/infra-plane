// The image-updates.read job kind (spec 075 FR-007, effect read): asks every source for findings,
// stores the read, and leaves one line in the schedule's run history. It writes only infra-plane's
// own records; the Inbox reads the same findings. No default schedule is made: the operator adds
// one on Automation, as for the drift check.
import { z } from "zod";
import { defineJob, type JobKind } from "../scheduler/job-types.js";
import type { ImageUpdatesService } from "./service.js";

export const IMAGE_UPDATES_READ_JOB_ID = "image-updates.read";

export const createImageUpdatesReadJob = (service: Pick<ImageUpdatesService, "read">): JobKind =>
  defineJob({
    id: IMAGE_UPDATES_READ_JOB_ID,
    title: "Read available image updates",
    input: z.object({}).strict(),
    effect: "read",
    async run(ctx) {
      const check = await service.read({ deadline: ctx.deadline });
      const failed = check.sources.filter((s) => s.state === "failed");
      const total = check.sources.length;
      const summary = `${total} source${total === 1 ? "" : "s"} read, ${check.findingIds.length} update${
        check.findingIds.length === 1 ? "" : "s"
      } available${failed.length > 0 ? `, ${failed.length} failed` : ""}`;
      return {
        // A read where every source failed did not see the estate.
        outcome: total > 0 && failed.length === total ? "failed" : "succeeded",
        summary,
        rows: check.sources.map((s) => ({
          source: s.id,
          state: s.state,
          error: s.error,
          findings: s.findings,
          notChecked: s.notChecked.length,
          notComparable: s.notComparable,
        })),
      };
    },
  });
