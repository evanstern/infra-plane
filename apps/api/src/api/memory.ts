// The memory wiki (spec 179, ADR-0134). Operator session only. These are API routes and never
// registry tools: accepting, dropping and undoing are the operator's own acts.
//
// GET  /api/memory                              → MemoryStatus            (memory.status)
// GET  /api/memory/notes?state=&limit=&cursor=  → { enabled, items, nextCursor }  (memory.list)
// GET  /api/memory/notes/:id                    → MemoryNote              (memory.get)
// POST /api/memory/notes {title, body, tags?}   → { note, review }        (memory.propose)
// POST /api/memory/notes/:id/accept {expectedVersion, opened?} → MemoryChange (memory.accept)
// POST /api/memory/notes/:id/drop   {expectedVersion}          → MemoryChange (memory.drop)
// POST /api/memory/notes/:id/renew  {expectedVersion}          → MemoryChange (memory.renew)
// POST /api/memory/notes/:id/undo   {token}                    → MemoryNote   (memory.undo)
//
// Each call writes one audit entry holding the note id and version, never the title or the body.
import {
  MEMORY_ID_RE,
  MEMORY_STATES,
  memoryAcceptBodySchema,
  memoryCreateBodySchema,
  memoryDropBodySchema,
  memoryRenewBodySchema,
  memoryUndoBodySchema,
} from "@infra-plane/contracts";
import { GateError, type MemoryService } from "@infra-plane/core";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput, readBody } from "./input.js";

const idSchema = z.object({ id: z.string().regex(MEMORY_ID_RE, "not a note id") });
const querySchema = z.object({
  state: z.enum(MEMORY_STATES).default("pending"),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(200).optional(),
});

export const memoryRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: Context<ApiEnv>): MemoryService => {
    const s = c.get("services").memory;
    if (!s) {
      throw new GateError(
        "unsupported",
        "memory is off; set IP_MEMORY (see docs/memory/README.md)",
      );
    }
    return s;
  };

  r.get("/", (c) =>
    audited(c, "memory.status", {}, async (actor) => {
      const memory = c.get("services").memory;
      if (!memory) {
        return c.json({
          enabled: false,
          adapter: null,
          location: null,
          remote: null,
          push: false,
          lastCommit: null,
          counts: { pending: 0, accepted: 0, expired: 0 },
          ttlDays: 0,
        });
      }
      return c.json(await memory.status(actor));
    }),
  );

  r.get("/notes", (c) =>
    audited(
      c,
      "memory.list",
      { args: { state: c.req.query("state") ?? "pending" } },
      async (actor) => {
        const q = parseInput(querySchema, c.req.query());
        const memory = c.get("services").memory;
        if (!memory) return c.json({ enabled: false, items: [], nextCursor: null });
        const page = await memory.list(actor, {
          state: q.state,
          ...(q.limit !== undefined ? { limit: q.limit } : {}),
          ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
        });
        return c.json({ enabled: true, items: page.items, nextCursor: page.nextCursor });
      },
    ),
  );

  r.get("/notes/:id", (c) =>
    audited(c, "memory.get", { target: { noteId: c.req.param("id") } }, async (actor) => {
      const { id } = parseInput(idSchema, c.req.param());
      return c.json(await serviceOf(c).get(actor, id));
    }),
  );

  r.post("/notes", async (c) => {
    const raw = await readBody(c);
    return audited(c, "memory.propose", {}, async (actor, produced) => {
      const body = parseInput(memoryCreateBodySchema, raw);
      const out = await serviceOf(c).propose(actor, body, {
        proposer: { kind: "operator", id: actor.kind === "operator" ? "operator" : "unknown" },
      });
      produced.target = { noteId: out.note.id };
      produced.args = { noteId: out.note.id, version: out.note.version, review: out.review };
      return c.json(out, 201);
    });
  });

  r.post("/notes/:id/accept", async (c) => {
    const raw = await readBody(c);
    return audited(
      c,
      "memory.accept",
      { target: { noteId: c.req.param("id") } },
      async (actor, produced) => {
        const { id } = parseInput(idSchema, c.req.param());
        const body = parseInput(memoryAcceptBodySchema, raw);
        const out = await serviceOf(c).accept(actor, id, {
          expectedVersion: body.expectedVersion,
          ...(body.opened !== undefined ? { opened: body.opened } : {}),
        });
        produced.args = { noteId: id, version: out.note?.version, opened: body.opened === true };
        return c.json(out);
      },
    );
  });

  r.post("/notes/:id/drop", async (c) => {
    const raw = await readBody(c);
    return audited(
      c,
      "memory.drop",
      { target: { noteId: c.req.param("id") } },
      async (actor, produced) => {
        const { id } = parseInput(idSchema, c.req.param());
        const body = parseInput(memoryDropBodySchema, raw);
        const out = await serviceOf(c).drop(actor, id, { expectedVersion: body.expectedVersion });
        produced.args = { noteId: id, version: body.expectedVersion };
        return c.json(out);
      },
    );
  });

  r.post("/notes/:id/renew", async (c) => {
    const raw = await readBody(c);
    return audited(
      c,
      "memory.renew",
      { target: { noteId: c.req.param("id") } },
      async (actor, produced) => {
        const { id } = parseInput(idSchema, c.req.param());
        const body = parseInput(memoryRenewBodySchema, raw);
        const out = await serviceOf(c).renew(actor, id, { expectedVersion: body.expectedVersion });
        produced.args = { noteId: id, version: out.note?.version };
        return c.json(out);
      },
    );
  });

  r.post("/notes/:id/undo", async (c) => {
    const raw = await readBody(c);
    return audited(
      c,
      "memory.undo",
      { target: { noteId: c.req.param("id") } },
      async (actor, produced) => {
        const { id } = parseInput(idSchema, c.req.param());
        const body = parseInput(memoryUndoBodySchema, raw);
        const note = await serviceOf(c).undo(actor, id, body.token);
        produced.args = { noteId: id, version: note.version };
        return c.json(note);
      },
    );
  });

  return r;
};
