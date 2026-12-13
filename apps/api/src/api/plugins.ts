// Out-of-process adapter plugins (spec 126 D8). Operator session only; mounted under /api. Read
// only: it lists the configured plugins with the ports each one fills, and Check asks one plugin to
// describe itself. Nothing is written to a plugin or stored. Each call is audited once; Check is a
// POST that only looks, so it is audited as a read.
//
// GET  /api/plugins              → PluginsView  (plugins.list)
// POST /api/plugins/:name/check  → PluginCheck  (plugin.check): plugin.describe, protocol and ports
//
// Settings pages are owners only (ADR-0100): the authorization middleware treats `/plugins` like
// `/realm`.
import type { PluginsView } from "@infra-plane/contracts";
import { PortError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

const EMPTY: PluginsView = { plugins: [] };

export const pluginRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "plugins.list", {}, async () => {
      const { plugins } = c.get("services");
      return c.json(plugins ? plugins.view() : EMPTY);
    }),
  );

  r.post("/:name/check", (c) => {
    const name = c.req.param("name");
    return audited(c, "plugin.check", { kind: "read", target: { plugin: name } }, async () => {
      const { plugins } = c.get("services");
      const checked = plugins ? await plugins.check(name) : null;
      if (checked === null) throw new PortError("NotFound", "no such plugin");
      return c.json(checked);
    });
  });

  return r;
};
