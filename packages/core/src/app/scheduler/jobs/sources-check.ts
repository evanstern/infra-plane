// sources.check (spec 047 D5, read): probes every configured source the way readiness does and
// records which answered and how long each took. Rows carry words and milliseconds only: no URL,
// host, key or error text.
import { z } from "zod";
import { isPortError } from "../../../ports/errors.js";
import { defineJob, type JobContext, type JobRow, type SourceProbe } from "../job-types.js";

/** No single probe waits longer than this, whatever the job's own deadline is. */
const PROBE_LIMIT_MS = 10_000;

type Result = "answered" | "no answer" | "unauthorized";

const probeOne = async (source: SourceProbe, ctx: JobContext): Promise<JobRow> => {
  const started = ctx.clock().getTime();
  const limit = Math.max(0, Math.min(PROBE_LIMIT_MS, ctx.deadline.getTime() - Date.now()));
  const deadline = new Date(Date.now() + limit);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("deadline")), limit);
  });
  let result: Result = "answered";
  try {
    await Promise.race([source.probe(deadline), timeout]);
  } catch (err) {
    result = isPortError(err, "Forbidden") ? "unauthorized" : "no answer";
  } finally {
    clearTimeout(timer);
  }
  return { name: source.name, result, ms: Math.max(0, ctx.clock().getTime() - started) };
};

export const sourcesCheck = defineJob({
  id: "sources.check",
  title: "Check sources",
  input: z.object({}).strict(),
  effect: "read",
  async run(ctx) {
    if (ctx.sources.length === 0) return { outcome: "succeeded", summary: "no sources configured" };
    const rows = await Promise.all(ctx.sources.map((s) => probeOne(s, ctx)));
    const answered = rows.filter((r) => r.result === "answered").length;
    return {
      outcome: answered === rows.length ? "succeeded" : "failed",
      summary: `${answered} of ${rows.length} sources answered`,
      rows,
    };
  },
});
