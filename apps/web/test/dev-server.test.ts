// @vitest-environment node

import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

// Regression for TASK-88: under `pnpm dev` every page returned 500 because Vite 8's tsconfigPaths
// could not resolve the package-name `extends` in workspace tsconfigs. This starts Vite the way
// apps/server/src/dev.ts does (real config, middleware mode, no HMR socket) and renders pages.
//
// It runs in a child node process with the test runner's environment stripped, so it matches `pnpm dev`.
const webRoot = fileURLToPath(new URL("..", import.meta.url));

const probe = `
import { createServer } from "vite";
const vite = await createServer({
  root: process.cwd(),
  appType: "custom",
  server: { middlewareMode: true, hmr: false },
  logLevel: "silent",
});
const out = { configFile: vite.config.configFile, pages: {}, client: null };
try {
  const mod = await vite.ssrLoadModule("/server.ts");
  const handle = mod.createWebHandler();
  const ctx = (name) => ({
    identity: async () => name ? { subject: "sub-1", issuer: "https://issuer.test", displayName: name } : null,
    csrfToken: async () => name ? "csrf-test-token" : null,
  });
  const visit = async (key, path, name) => {
    const res = await handle(new Request("http://localhost" + path), ctx(name));
    out.pages[key] = { status: res.status, type: res.headers.get("content-type"), html: await res.text() };
  };
  await visit("signed-out", "/estate", null);
  for (const p of ["/estate", "/plans", "/audit"]) await visit("in:" + p, p, "Ada Operator");
  const client = await vite.environments.client.transformRequest("/app/root.tsx");
  out.client = Boolean(client && client.code);
} catch (e) {
  out.error = e instanceof Error ? e.message : String(e);
} finally {
  await vite.close();
}
console.log("PROBE:" + JSON.stringify(out));
`;

interface Page {
  status: number;
  type: string | null;
  html: string;
}
interface Probe {
  configFile: string;
  pages: Record<string, Page>;
  client: boolean | null;
  error?: string;
}

// Vitest and pnpm set these variables; `pnpm dev` does not, and with them present the bug does
// not reproduce (verified: red only once they are stripped).
const STRIPPED = new Set([
  "NODE_PATH",
  "NODE_ENV",
  "MODE",
  "DEV",
  "PROD",
  "SSR",
  "TEST",
  "BASE_URL",
]);
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !k.startsWith("VITEST") && !STRIPPED.has(k)),
);

describe("web dev server (Vite, real config)", () => {
  it("renders pages and transforms modules with the app's own vite.config.ts", async () => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--input-type=module", "-e", probe],
      { cwd: webRoot, env, timeout: 90_000, maxBuffer: 32 * 1024 * 1024 },
    );
    const line = stdout.split("\n").find((l) => l.startsWith("PROBE:"));
    expect(line, stdout).toBeDefined();
    const result = JSON.parse((line ?? "").slice("PROBE:".length)) as Probe;

    expect(result.error).toBeUndefined();
    expect(result.configFile).toBe(`${webRoot}vite.config.ts`);
    for (const [key, page] of Object.entries(result.pages)) {
      expect(page.status, key).toBe(200);
      expect(page.type, key).toContain("text/html");
      expect(page.html, key).toContain(key === "signed-out" ? "Sign in" : "Ada Operator");
    }
    expect(Object.keys(result.pages)).toHaveLength(4);
    expect(result.client).toBe(true);
  }, 120_000);
});
