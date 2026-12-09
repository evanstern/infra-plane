// @vitest-environment node

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { WebLoadContext, WebRequestHandler } from "@infra-plane/core";
import { beforeAll, describe, expect, it } from "vitest";

// Runs against the built bundle (`pnpm --filter @infra-plane/web build`); skipped when absent.
const bundlePath = fileURLToPath(new URL("../build/server/index.js", import.meta.url));
const built = existsSync(bundlePath);

function context(operator: string | null): WebLoadContext {
  return {
    identity: async () =>
      operator ? { subject: "sub-1", issuer: "https://issuer.test", displayName: operator } : null,
    csrfToken: async () => (operator ? "csrf-test-token" : null),
  };
}

describe.skipIf(!built)("web SSR bundle", () => {
  // Imported in beforeAll, never at collection time: a skipped suite must not load the bundle.
  let handle: WebRequestHandler;
  beforeAll(async () => {
    const { createWebHandler } = (await import(bundlePath)) as {
      createWebHandler: () => WebRequestHandler;
    };
    handle = createWebHandler();
  });
  const get = (path: string, ctx: WebLoadContext) =>
    handle(new Request(`http://localhost${path}`), ctx);

  it("renders the sign-in card when there is no operator", async () => {
    const response = await get("/", context(null));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("Sign in");
    expect(html).toContain("/auth/sign-in");
  });

  it("renders the shell with nav and operator name", async () => {
    const response = await get("/", context("Ada Operator"));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Ada Operator");
    for (const label of ["Inventory", "Plans", "Audit", "Agent keys"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('action="/auth/sign-out"');
    expect(html).toContain("csrf-test-token");
  });

  it("renders the shell for every new route", async () => {
    for (const path of ["/vms/9001", "/plans", "/plans/urn%3Aip%3Aplan%3A1", "/audit"]) {
      const response = await get(path, context("Ada Operator"));
      expect(response.status, path).toBe(200);
      expect(await response.text(), path).toContain("Ada Operator");
    }
  });
});
