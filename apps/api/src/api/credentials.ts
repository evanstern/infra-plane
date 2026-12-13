// Credential broker view (spec 115 D6, ADR-0101). Operator session only; mounted under /api. The
// call is audited once by `audited`. It lists which broker adapter serves each target kind, the
// root source by name (never a value) and the ids of the last credentials issued and revoked. No
// schema or code path here can carry a credential's value.
//
// GET /api/credentials → CredentialsView  (credentials.list)
//
// Owners only (ADR-0100): the authorization middleware treats `/credentials` as a Settings page,
// so it needs `settings.manage` like the other Settings pages.
import type { CredentialsView } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const credentialsRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "credentials.list", {}, async () => {
      const { credentials, clock } = c.get("services");
      if (!credentials) {
        const empty: CredentialsView = { adapters: [], recent: [], readAt: clock().toISOString() };
        return c.json(empty);
      }
      return c.json(await credentials.view());
    }),
  );

  return r;
};
