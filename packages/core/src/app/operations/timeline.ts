// The read operation list_timeline (spec 043): the same events and filters as GET /api/timeline,
// with the kinds as an array. A bad filter or cursor is a refusal carrying its registry code.

import { timelinePageSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { isTimelineError, TimelineError } from "../../domain/timeline.js";
import { filterTimelineEvents } from "../authz/filters.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const listTimeline = defineOperation({
  id: "list_timeline",
  description:
    "List recent changes across the estate, newest first: plans, applied changes, backup " +
    "runs, restore proofs and agent keys. Filter by time window, entity, kind and actor. To find " +
    "a change by a name, such as a snapshot name, pass q: a case-insensitive text search over " +
    "the summary, the entity and the parameters. entity takes an entity key (vm:101), not a name.",
  input: z.object({
    from: z.string().optional(),
    to: z.string().optional(),
    entity: z.string().optional(),
    kinds: z.array(z.string()).optional(),
    actor: z.string().optional(),
    q: z.string().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  }),
  output: timelinePageSchema,
  effect: "read",
  hints: READ_ONLY,
  evidence: { target: (a) => (a.entity ? `timeline ${a.entity}` : "timeline") },
  scopeFilter: async (r, allow) => ({ ...r, events: await filterTimelineEvents(r.events, allow) }),
  run: async ({ services }, { kinds, ...rest }) => {
    try {
      return await services.timeline.list({ ...rest, ...(kinds ? { kind: kinds } : {}) });
    } catch (err) {
      if (isTimelineError(err)) {
        // A name is not an entity key: point to the text search (spec 099 D4).
        if (err.code === "timeline.invalid_filter" && err.message.startsWith("entity:")) {
          throw refusalOf(
            new TimelineError(
              err.code,
              `${err.message}. To search by a name, such as a snapshot name, use q instead of entity`,
            ),
          );
        }
        throw refusalOf(err);
      }
      throw err;
    }
  },
});
