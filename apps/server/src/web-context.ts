// Per-request WebLoadContext for the React Router UI (research R7). The UI bridge (T037) passes
// this to the web bundle's request handler; loaders call it instead of making HTTP requests.

import { lookupSession, operatorView } from "@infra-plane/api";
import type { WebLoadContext } from "@infra-plane/core";
import type { Context } from "hono";
import type { AppEnv } from "./env.js";

/** identity() and csrfToken() share one session lookup, memoised for the request. */
export const buildWebLoadContext = (c: Context<AppEnv>, timeZone?: string): WebLoadContext => ({
  ...(timeZone ? { timeZone } : {}),
  identity: async () => {
    const s = await lookupSession(c);
    return s ? operatorView(s) : null;
  },
  csrfToken: async () => (await lookupSession(c))?.csrfToken ?? null,
});
