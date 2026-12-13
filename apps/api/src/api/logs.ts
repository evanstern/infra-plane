// Central log store reads (spec 061, contracts/surfaces.md). Operator session only; mounted under
// /api. Every route answers "not found" when no log store is configured (the feature is absent).
//
// POST /api/logs/query     LogQueryInput               → LogQueryPage      (logs.query)
// POST /api/logs/native    { text, from, to, limit }   → LogQueryPage      (logs.native)
// POST /api/logs/count     LogQueryInput + stepSec     → LogCounts         (logs.count)
// GET  /api/logs/new-since ?entity&hours               → PatternReport     (logs.new_since)
// POST /api/logs/draft     { question }                → QueryDraft        (logs.draft)
// GET  /api/logs/store                                 → LogStoreView      (logs.store)
//
// Each call is audited once by `audited`, as a read; a native query is audited with its text and a
// draft with its question. Store failures arrive as `logs.*` GateErrors from the log service and
// are answered by the audited wrapper with the registry's code and status.
import {
  logCountInputSchema,
  logDraftInputSchema,
  logNativeInputSchema,
  logQueryInputSchema,
  newSinceQuerySchema,
} from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { notFound } from "../errors.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const logsRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.use("*", async (c, next) => {
    if (!c.get("services").logs) return notFound(c);
    await next();
  });

  r.post("/query", async (c) => {
    const raw = await readBody(c);
    return audited(c, "logs.query", { kind: "read", args: asRecord(raw) }, async () => {
      const input = parseInput(logQueryInputSchema, raw);
      const logs = c.get("services").logs;
      if (!logs) return notFound(c);
      return c.json(await logs.query(input, "api"));
    });
  });

  r.post("/native", async (c) => {
    const raw = await readBody(c);
    return audited(c, "logs.native", { kind: "read", args: asRecord(raw) }, async () => {
      const input = parseInput(logNativeInputSchema, raw);
      const logs = c.get("services").logs;
      if (!logs) return notFound(c);
      return c.json(await logs.native(input, "api"));
    });
  });

  r.post("/count", async (c) => {
    const raw = await readBody(c);
    return audited(c, "logs.count", { kind: "read", args: asRecord(raw) }, async () => {
      const input = parseInput(logCountInputSchema, raw);
      const logs = c.get("services").logs;
      if (!logs) return notFound(c);
      return c.json(await logs.count(input));
    });
  });

  r.get("/new-since", (c) => {
    const q = c.req.query();
    return audited(c, "logs.new_since", { args: q }, async () => {
      const input = parseInput(newSinceQuerySchema, q);
      const logs = c.get("services").logs;
      if (!logs) return notFound(c);
      return c.json(await logs.newSince(input));
    });
  });

  r.post("/draft", async (c) => {
    const raw = await readBody(c);
    return audited(c, "logs.draft", { args: asRecord(raw) }, async () => {
      const input = parseInput(logDraftInputSchema, raw);
      const logs = c.get("services").logs;
      if (!logs) return notFound(c);
      return c.json(await logs.draft(input));
    });
  });

  r.get("/store", (c) =>
    audited(c, "logs.store", {}, async () => {
      const logs = c.get("services").logs;
      if (!logs) return notFound(c);
      return c.json(logs.view());
    }),
  );

  return r;
};
