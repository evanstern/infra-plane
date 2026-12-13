// Context engine reads (spec 082 D4). Operator session only; mounted under /api, so requireSession
// and requireCsrf already ran, and an agent key is refused before it gets here. Read-only: the
// engines are configured in files and the environment. Each call is audited once by `audited`.
//
// GET /api/engines          → EngineList    (engines.list)
// GET /api/engines/:engine  → EngineDetail  (engines.get); 404 for a name no engine has
//
// GET /api/engines/:engine/retrieval → EngineRetrieval (engines.retrieval); 404 for an unknown name
//   The Retrieval tab (spec 084): counted from the answer and engine-call records, no engine is called.
//
// GET /api/engines/:engine/health → EngineHealth (engines.health); 404 for an unknown name
//   The Health tab (spec 085): the 48-cell strip, the per-call rows and the streak facts, from the
//   engine-call records only. The detail response also carries `unreachable` while it is.
//
// POST /api/engines/:engine/search { query } → EngineSearchResult (engines.search)
// POST /api/engines/:engine/fetch   { id }    → EngineFetchResult  (engines.fetch)
//   Try a search (spec 083): one call to one engine under its own deadline. A read, audited as
//   one (Q16): the entry names the engine and the query (or id) and the result's outcome, count
//   and time. No answer, conversation, handle or citation record is written. An engine that
//   fails or times out is a 200 with that outcome; only an unknown engine is a 404.
//
// No URL, token, header or secret value is in any response: the service never holds one.
import {
  type EngineDetail,
  type EngineHealth,
  type EngineList,
  type EngineRetrieval,
  engineFetchRequestSchema,
  engineSearchRequestSchema,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const enginesRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "engines.list", {}, async () => {
      const engines = c.get("services").engines;
      const list: EngineList = engines ? await engines.list() : { engines: [], adapters: 0 };
      return c.json(list);
    }),
  );

  r.get("/:engine", (c) => {
    const name = c.req.param("engine");
    return audited(c, "engines.get", { target: { entity: `engine:${name}` } }, async () => {
      const detail: EngineDetail | null = (await c.get("services").engines?.get(name)) ?? null;
      if (!detail) throw new GateError("not-found", `No context engine is named ${name}.`);
      return c.json(detail);
    });
  });

  r.get("/:engine/retrieval", (c) => {
    const name = c.req.param("engine");
    return audited(c, "engines.retrieval", { target: { entity: `engine:${name}` } }, async () => {
      const retrieval: EngineRetrieval | null =
        (await c.get("services").engines?.retrieval(name)) ?? null;
      if (!retrieval) throw new GateError("not-found", `No context engine is named ${name}.`);
      return c.json(retrieval);
    });
  });

  r.get("/:engine/health", (c) => {
    const name = c.req.param("engine");
    return audited(c, "engines.health", { target: { entity: `engine:${name}` } }, async () => {
      const health: EngineHealth | null = (await c.get("services").engines?.health(name)) ?? null;
      if (!health) throw new GateError("not-found", `No context engine is named ${name}.`);
      return c.json(health);
    });
  });

  r.post("/:engine/search", async (c) => {
    const name = c.req.param("engine");
    const raw = await readBody(c);
    return audited(
      c,
      "engines.search",
      {
        kind: "read",
        target: { entity: `engine:${name}` },
        args: { engine: name, query: asRecord(raw).query ?? null },
      },
      async (_actor, produced) => {
        const { query } = parseInput(engineSearchRequestSchema, raw);
        const result = await c.get("services").engines?.trySearch(name, query);
        if (!result) throw new GateError("not-found", `No context engine is named ${name}.`);
        produced.target = {
          entity: `engine:${name}`,
          hits: result.hits.length,
          outcome: result.outcome,
          ms: result.ms,
        };
        return c.json(result);
      },
    );
  });

  r.post("/:engine/fetch", async (c) => {
    const name = c.req.param("engine");
    const raw = await readBody(c);
    return audited(
      c,
      "engines.fetch",
      {
        kind: "read",
        target: { entity: `engine:${name}` },
        args: { engine: name, id: asRecord(raw).id ?? null },
      },
      async (_actor, produced) => {
        const { id } = parseInput(engineFetchRequestSchema, raw);
        const result = await c.get("services").engines?.tryFetch(name, id);
        if (!result) throw new GateError("not-found", `No context engine is named ${name}.`);
        produced.target = {
          entity: `engine:${name}`,
          found: result.item !== null,
          outcome: result.outcome,
          ms: result.ms,
        };
        return c.json(result);
      },
    );
  });

  return r;
};
