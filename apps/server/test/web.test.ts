// UI bridge (T037): reserved paths never reach the web handler, assets are served from the client
// build, and pages get a per-request WebLoadContext resolved from the session cookie.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WebLoadContext } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, signIn, startHarness } from "./harness.js";

describe("UI bridge", () => {
  let h: Harness;
  const calls: { path: string; identity: unknown; csrf: unknown }[] = [];
  const clientRoot = mkdtempSync(join(tmpdir(), "ip-client-"));

  beforeAll(async () => {
    mkdirSync(join(clientRoot, "assets"));
    writeFileSync(join(clientRoot, "assets", "app-abc123.js"), "console.log(1)");
    mkdirSync(join(clientRoot, "fonts"));
    writeFileSync(join(clientRoot, "fonts", "demo.woff2"), "font");
    h = await startHarness({
      web: {
        clientRoot,
        loadHandler: async () => async (request: Request, ctx: WebLoadContext) => {
          calls.push({
            path: new URL(request.url).pathname,
            identity: await ctx.identity(),
            csrf: await ctx.csrfToken(),
          });
          return new Response("<html>page</html>", { headers: { "content-type": "text/html" } });
        },
      },
    });
  });
  afterAll(() => h.close());

  it("serves hashed assets with immutable caching and never calls the handler", async () => {
    const before = calls.length;
    const res = await h.app.request("/assets/app-abc123.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect((await h.app.request("/assets/missing.js")).status).toBe(404);
    expect(calls.length).toBe(before);
  });

  it("serves public fonts from the client build and never calls the handler", async () => {
    const before = calls.length;
    const res = await h.app.request("/fonts/demo.woff2");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age");
    expect((await h.app.request("/fonts/missing.woff2")).status).toBe(404);
    expect(calls.length).toBe(before);
  });

  it.each(["/api/nope", "/auth/nope", "/mcp/nope", "/healthz/nope", "/readyz/nope"])(
    "reserved path %s never reaches the handler",
    async (path) => {
      const before = calls.length;
      await h.app.request(path);
      expect(calls.length).toBe(before);
    },
  );

  it("a page request without a session gets identity null", async () => {
    const res = await h.app.request("/plans");
    expect(res.status).toBe(200);
    expect(calls.at(-1)).toEqual({ path: "/plans", identity: null, csrf: null });
  });

  it("a page request with an operator session gets the operator and a CSRF token", async () => {
    const s = await signIn(h, "operator@example.internal", "/");
    expect(s.cookie).toBeTruthy();
    await h.app.request("/agent-keys", { headers: { cookie: `ip_session=${s.cookie}` } });
    const last = calls.at(-1);
    expect(last?.path).toBe("/agent-keys");
    expect(last?.identity).toMatchObject({ displayName: expect.any(String) });
    expect(typeof last?.csrf).toBe("string");
  });

  it("answers 503 with a build hint when the web build is missing", async () => {
    const bare = await startHarness({
      web: { clientRoot, loadHandler: () => Promise.reject(new Error("no build")) },
    });
    const res = await bare.app.request("/");
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("not built");
    await bare.close();
  });
});
