// Captures the second-context-engine screens (spec 071, T009): the Ask screen with the Personal
// sources switch on and an answer that cites the demo `notes`, the same question with the switch
// off, and Settings > Sources, at 1440 px and 390 px, light and dark. Written to
// specs/071-second-context-engine/screens/. It also drives the same steps as e2e/mcp-sources.spec.ts
// through the real UI, so the selectors that spec uses are proven here.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store and the fake hypervisor (apps/server/test/harness.ts) with the demo sources
// (IP_FAKE_SOURCE=true, which includes the personal `notes`) and the scripted demo model, and
// serves the built web bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/071-second-context-engine/capture-screens.ts"], testTimeout: 300000 },
//   });
//   EOF2
//   pnpm exec vitest run --config vitest.capture.config.ts; rm vitest.capture.config.ts
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import type { WebRequestHandler } from "../../packages/core/src/index.js";
import { ORIGIN, signIn, startHarness } from "../../apps/server/test/harness.js";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");

it("captures the screens", async () => {
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const h = await startHarness({
    configEnv: { IP_FAKE_SOURCE: "true", IP_LLM_KIND: "fake" },
    web: {
      loadHandler: async () => {
        const mod = (await import(pathToFileURL(webBuild).href)) as {
          createWebHandler: () => WebRequestHandler;
        };
        return mod.createWebHandler();
      },
    },
  });

  const signed = await signIn(h, "operator@example.internal");
  if (!signed.cookie) throw new Error("no session cookie");
  const cookie = `ip_session=${signed.cookie}`;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    // The browser sends this local port as its origin; the app only trusts its public URL.
    if (headers.has("origin")) headers.set("origin", ORIGIN);
    const r = await h.app.fetch(
      new Request(`http://localhost${req.url}`, {
        method: req.method,
        headers,
        ...(body.length > 0 && req.method !== "GET" && req.method !== "HEAD" ? { body } : {}),
        redirect: "manual",
      }),
    );
    const out: Record<string, string | string[]> = {};
    r.headers.forEach((v, k) => {
      if (k !== "set-cookie") out[k] = v;
    });
    const sc = r.headers.getSetCookie();
    if (sc.length > 0) out["set-cookie"] = sc;
    res.writeHead(r.status, out);
    if (r.body) Readable.fromWeb(r.body as never).pipe(res);
    else res.end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const browser = await chromium.launch();
  const outDir = join(here, "screens");
  mkdirSync(outDir, { recursive: true });

  const QUESTION = "Where is my spare disk kept?";
  const turn = (page: Page, n: number) => page.locator("[data-slot=turn]").nth(n);
  const ask = async (page: Page, label: string, question: string, n: number) => {
    await page.getByLabel(label).fill(question);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await turn(page, n).waitFor();
    await page.waitForFunction(
      (i) => document.querySelectorAll("[data-slot=turn]")[i]?.getAttribute("data-status") === "done",
      n,
      { timeout: 40_000 },
    );
    await page.waitForFunction(
      (i) => {
        const t = document.querySelectorAll("[data-slot=turn]")[i];
        return !!t && t.querySelectorAll("[data-slot=citation-chip][data-state=checking]").length === 0;
      },
      n,
      { timeout: 40_000 },
    );
  };

  try {
    for (const scheme of ["light", "dark"] as const) {
      for (const width of [1440, 390] as const) {
        const context = await browser.newContext({
          viewport: { width, height: width === 1440 ? 900 : 844 },
          deviceScaleFactor: 1,
          colorScheme: scheme,
        });
        await context.addCookies([{ name: "ip_session", value: signed.cookie as string, url: origin }]);
        const page: Page = await context.newPage();
        const shot = (name: string) =>
          page.screenshot({ path: join(outDir, `${name}-${width}-${scheme}.png`), fullPage: true });
        const settle = async () => {
          await page.waitForLoadState("networkidle");
          await page.waitForTimeout(400);
        };

        // On: off by default, switched on, the answer cites the demo note.
        await page.goto(`${origin}/ask`);
        await page.getByRole("heading", { name: "Ask", exact: true }).waitFor();
        const toggle = page.getByRole("checkbox", { name: "Personal sources" });
        await toggle.waitFor();
        expect(await toggle.isChecked()).toBe(false);
        await toggle.check();
        await ask(page, "Ask a question", QUESTION, 0);
        await page.waitForURL(/\/ask\/.+/);
        expect(await turn(page, 0).locator("[data-slot=sources-searched]").textContent()).toContain(
          "notes (personal)",
        );
        expect(await turn(page, 0).locator("[data-slot=citation-chip]").count()).toBeGreaterThan(0);
        expect(await page.getByRole("checkbox", { name: "Personal sources" }).isChecked()).toBe(true);
        await settle();
        await shot("mcp-ask-on");

        // Off, in a new conversation: notes is not searched.
        await page.goto(`${origin}/ask`);
        await page.getByRole("checkbox", { name: "Personal sources" }).waitFor();
        expect(await page.getByRole("checkbox", { name: "Personal sources" }).isChecked()).toBe(false);
        await ask(page, "Ask a question", QUESTION, 0);
        expect(await turn(page, 0).locator("[data-slot=sources-searched]").textContent()).not.toContain(
          "notes",
        );
        await settle();
        await shot("mcp-ask-off");

        // Settings > Sources.
        await page.goto(`${origin}/settings`);
        const table = page.getByRole("table", { name: "Configured sources" });
        await table.waitFor();
        expect(await table.locator("[data-slot=source-row]").first().textContent()).toContain("notes");
        await settle();
        await page.locator("[data-slot=sources-settings]").scrollIntoViewIfNeeded();
        await shot("mcp-settings-sources");
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
