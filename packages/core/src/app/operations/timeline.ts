// The read operation list_timeline (spec 043): the same events and filters as GET /api/timeline,
// with the kinds as an array. A bad filter or cursor is a refusal carrying its registry code.

import { timelinePageSchema } from "@infra-plane/contracts";
import { z } from "zod";
import { isTimelineError } from "../../domain/timeline.js";
import { filterTimelineEvents } from "../authz/filters.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const listTimeline = defineOperation({
  id: "list_timeline",
  description:
    "List recent changes across the estate, newest first: plans, applied changes, backup " +
    "runs, restore proofs and agent keys. Filter by time window, entity, kind and actor.",
  input: z.object({
    from: z.string().optional(),
    to: z.string().optional(),
    entity: z.string().optional(),
    kinds: z.array(z.string()).optional(),
    actor: z.string().optional(),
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
      if (isTimelineError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
