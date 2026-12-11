// The read tool list_timeline (spec 043): the same events and filters as GET /api/timeline, with
// the kinds as an array. A bad filter or cursor is a refusal carrying its registry code.
import { isTimelineError } from "@infra-plane/core";
import { z } from "zod";
import type { McpServices } from "../env.js";
import { type AuditedToolHost, refusalOf, registerAuditedTool } from "../server.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

export const registerTimelineTools = (host: AuditedToolHost, services: McpServices): void => {
  registerAuditedTool(
    host,
    "list_timeline",
    {
      description:
        "List recent changes across the estate, newest first: plans, applied changes, backup " +
        "runs, restore proofs and agent keys. Filter by time window, entity, kind and actor.",
      inputSchema: z.object({
        from: z.string().optional(),
        to: z.string().optional(),
        entity: z.string().optional(),
        kinds: z.array(z.string()).optional(),
        actor: z.string().optional(),
        limit: z.number().int().optional(),
        cursor: z.string().optional(),
      }),
      annotations: READ_ONLY,
    },
    async ({ kinds, ...rest }) => {
      try {
        return {
          ...(await services.timeline.list({ ...rest, ...(kinds ? { kind: kinds } : {}) })),
        };
      } catch (err) {
        if (isTimelineError(err)) throw refusalOf(err);
        throw err;
      }
    },
  );
};
