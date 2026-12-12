// digest.weekly (spec 054 D2, record): writes one weekly digest report and nothing else. The work
// is the report service's, handed in through the job services; a deployment without one fails the
// run with a plain summary instead of writing half a report.
import { digestJobInputSchema } from "@infra-plane/contracts";
import { defineJob } from "../job-types.js";

export const digestWeekly = defineJob({
  id: "digest.weekly",
  title: "Write weekly digest",
  input: digestJobInputSchema,
  effect: "record",
  async run(ctx, input) {
    const write = ctx.services?.writeDigest;
    if (!write) return { outcome: "failed", summary: "reports are not configured" };
    const written = await write(input);
    const facts = written.sections.reduce((n, s) => n + s.facts + s.omitted, 0);
    return {
      outcome: "succeeded",
      summary: `digest written: ${facts} facts in ${written.sections.length} sections`,
      rows: written.sections.map((s) => ({ section: s.id, facts: s.facts, omitted: s.omitted })),
    };
  },
});
