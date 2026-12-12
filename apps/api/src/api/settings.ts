// Settings reads (spec 071 D8). Operator session only; mounted under /api, so requireSession and
// requireCsrf already ran, and an agent key is refused before it gets here. Read-only: the source
// configuration is data on disk, never edited here. Each call is audited once by `audited`.
//
// GET /api/settings/sources → { sources }   (settings.sources.list)
import type { SourceSettingsList } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const settingsRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/sources", (c) =>
    audited(c, "settings.sources.list", {}, async () => {
      const list = c.get("services").sourceSettings?.() ?? [];
      return c.json({ sources: [...list] } satisfies SourceSettingsList);
    }),
  );

  return r;
};
