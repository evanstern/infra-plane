// Context engine reads (spec 082 D4). Operator session only; mounted under /api, so requireSession
// and requireCsrf already ran, and an agent key is refused before it gets here. Read-only: the
// engines are configured in files and the environment. Each call is audited once by `audited`.
//
// GET /api/engines          → EngineList    (engines.list)
// GET /api/engines/:engine  → EngineDetail  (engines.get); 404 for a name no engine has
//
// No URL, token, header or secret value is in any response: the service never holds one.
import type { EngineDetail, EngineList } from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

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

  return r;
};
