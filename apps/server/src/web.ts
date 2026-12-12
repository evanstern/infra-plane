// The server half of the UI bridge (T037, research R7).
// Order: reserved server paths are routed before this module is mounted; here hashed assets are
// served from the web client build, and every other request goes to the React Router handler with
// a per-request WebLoadContext. The handler is loaded lazily, so the API and the tests boot
// without a web build.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { sendError } from "@infra-plane/api";
import type { WebRequestHandler } from "@infra-plane/core";
import type { Hono } from "hono";
import type { AppEnv } from "./env.js";
import { buildWebLoadContext } from "./web-context.js";

/** Paths the web handler never sees: they belong to the server (or fall through to a 404). */
export const RESERVED_PREFIXES = [
  "/api",
  "/auth",
  "/mcp",
  "/healthz",
  "/readyz",
  "/assets",
  "/fonts",
  "/brand",
] as const;

/** Unhashed files copied from apps/web/public: self-hosted fonts and the brand SVGs. */
const PUBLIC_PREFIXES = ["/fonts", "/brand"] as const;

export const isReserved = (path: string): boolean =>
  RESERVED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

export interface WebOptions {
  /** Directory holding the client build (default: apps/web/build/client). */
  readonly clientRoot?: string;
  /** Loads the React Router handler (default: dynamic import of the web server build). */
  readonly loadHandler?: () => Promise<WebRequestHandler>;
  /** The deployment time zone, passed to the UI loaders (IP_TIMEZONE). */
  readonly timeZone?: string;
}

// apps/server/{src,dist}/web.* and apps/web/build/ sit in the same relative position in a
// worktree and in the image, so module-relative resolution works in both.
const webBuildDir = join(dirname(fileURLToPath(import.meta.url)), "../../web/build");

const defaultLoadHandler = async (): Promise<WebRequestHandler> => {
  const entry = pathToFileURL(join(webBuildDir, "server/index.js")).href;
  const mod = (await import(entry)) as { createWebHandler: () => WebRequestHandler };
  return mod.createWebHandler();
};

export const mountWeb = (app: Hono<AppEnv>, opts: WebOptions = {}): void => {
  const clientRoot = opts.clientRoot ?? join(webBuildDir, "client");
  const load = opts.loadHandler ?? defaultLoadHandler;
  let handler: Promise<WebRequestHandler> | null = null;

  app.get("/assets/*", async (c, next) => {
    await next();
    // Asset file names carry a content hash, so a found asset never changes.
    if (c.res.status === 200)
      c.res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.get("/assets/*", serveStatic({ root: clientRoot }));
  app.all("/assets/*", (c) => c.text("not found", 404));

  // Public files keep their names, so they are cached for a day, not forever.
  for (const prefix of PUBLIC_PREFIXES) {
    app.get(`${prefix}/*`, async (c, next) => {
      await next();
      if (c.res.status === 200) c.res.headers.set("Cache-Control", "public, max-age=86400");
    });
    app.get(`${prefix}/*`, serveStatic({ root: clientRoot }));
    app.all(`${prefix}/*`, (c) => c.text("not found", 404));
  }

  app.all("*", async (c) => {
    if (isReserved(c.req.path)) return sendError(c, "not-found");
    handler ??= load().catch((err: unknown) => {
      handler = null; // retry on the next request (for example after a build finishes)
      throw err;
    });
    let web: WebRequestHandler;
    try {
      web = await handler;
    } catch {
      return c.text("The web UI is not built. Run: pnpm --filter @infra-plane/web build", 503);
    }
    return web(c.req.raw, buildWebLoadContext(c, opts.timeZone));
  });
};
