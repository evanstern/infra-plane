// The expiry.collect job kind (spec 065 D5, effect read): reads every configured source and stores
// one `expiry-reading` record per run. It reads the outside world only and writes nothing to a
// source. A run fails only when every source failed. Rows hold source names and words only.
import { z } from "zod";
import { defineJob, type JobKind, type JobRow } from "../scheduler/job-types.js";
import type { ExpiryService } from "./service.js";

export const EXPIRY_COLLECT_JOB_ID = "expiry.collect";

export const createExpiryCollectJob = (service: Pick<ExpiryService, "collect">): JobKind =>
  defineJob({
    id: EXPIRY_COLLECT_JOB_ID,
    title: "Collect expiry readings",
    input: z.object({}).strict(),
    effect: "read",
    async run(ctx) {
      const result = await service.collect(ctx.deadline);
      const rows: JobRow[] = result.sources.map((s) => ({
        source: s.name,
        result: s.ok ? "read" : (s.error ?? "unreachable"),
      }));
      const failed = result.sources.filter((s) => !s.ok);
      const failedNote =
        failed.length > 0
          ? `; failed: ${failed.map((f) => `${f.name} (${f.error})`).join(", ")}`
          : "";
      return {
        outcome:
          result.sources.length > 0 && failed.length === result.sources.length
            ? "failed"
            : "succeeded",
        summary: `${result.sources.length - failed.length} of ${result.sources.length} sources read, ${result.items} items, ${result.tunnels} tunnels${failedNote}`,
        rows,
      };
    },
  });
