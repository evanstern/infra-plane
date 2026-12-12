// Captures the sentence-provenance screens (spec 069, T010): the Ask screen with documented,
// observed and inferred marks and a disagreement mark, and the disagreement view open (live side
// first, labelled followed), at 1440 px and 390 px, light and dark. Written to
// specs/069-sentence-provenance/screens/. It also drives the same steps as e2e/provenance.spec.ts
// through the real UI, so the selectors that spec uses are proven here.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store and the fake hypervisor (apps/server/test/harness.ts) with the scripted demo
// model and the demo document source, and serves the built web bundle on a local port.
// Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/069-sentence-provenance/capture-screens.ts"], testTimeout: 300000 },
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
import { createFakeHypervisor } from "../../packages/hypervisor-fake/src/index.js";
import { createDemoLlm } from "../../packages/llm-fake/src/index.js";
import { createFakeSource, DEMO_CORPUS, DEMO_SOURCE_NAME } from "../../packages/source-fake/src/index.js";
import { realQaFactories } from "../../apps/server/src/qa-wiring.js";
import { ORIGIN, signIn, startHarness } from "../../apps/server/test/harness.js";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");

it("captures the screens", async () => {
  const hypervisor = createFakeHypervisor();
  const docs = createFakeSource({ name: DEMO_SOURCE_NAME, kind: "document", items: DEMO_CORPUS });
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const h = await startHarness({
    hypervisor,
    configEnv: { IP_FAKE_SOURCE: "true", IP_LLM_KIND: "fake" },
    qa: {
      llm: createDemoLlm({ answerDelayMs: 0, judgeDelayMs: 0 }),
      sources: [docs, realQaFactories.sourceHypervisor(hypervisor, { uiBaseUrl: ORIGIN })],
      sourceDeadlineMs: 2000,
      maxTurns: 10,
      judgeMaxTokens: 256,
      probes: {},
    },
    web: {
      loadHandler: async () => {
        const mod = (await import(pathToFileURL(webBuild).href)) as {
          createWebHandler: () => WebRequestHandler;
        };
        const inner = mod.createWebHandler();
        return async (request, context) => {
          return inner(request, context);
        };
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

  const turn = (page: Page, n: number) => page.locator("[data-slot=turn]").nth(n);
  const sentence = (page: Page, n: number, text: string) =>
    turn(page, n).locator("[data-slot=sentence]", { hasText: text });
  const ask = async (page: Page, label: string, question: string, n: number) => {
    await page.getByLabel(label).fill(question);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await turn(page, n).waitFor();
    await page.waitForFunction(
      (i) => document.querySelectorAll("[data-slot=turn]")[i]?.getAttribute("data-status") === "done",
      n,
      { timeout: 40_000 },
    );
    // The judge settles the chips; provenance settles with it.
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

        // The same four questions as e2e/provenance.spec.ts, in one conversation.
        await page.goto(`${origin}/ask`);
        await page.getByRole("heading", { name: "Ask", exact: true }).waitFor();
        await ask(page, "Ask a question", "Where is the backup runbook kept?", 0);
        await page.waitForURL(/\/ask\/.+/);
        expect(
          await sentence(page, 0, "backup runbook is kept at")
            .locator("[data-slot=provenance-mark]")
            .getAttribute("data-state"),
        ).toBe("documented");

        await ask(page, "Ask a follow-up", "Which VMs are running on node-a right now?", 1);
        const live = sentence(page, 1, "are running on node-a");
        expect(await live.locator("[data-slot=provenance-mark]").getAttribute("data-state")).toBe(
          "observed",
        );
        expect(await live.locator("[data-slot=provenance-mark] .sr-only").textContent()).toBe(
          "observed (provenance)",
        );

        await ask(page, "Ask a follow-up", "When will the next backups run?", 2);
        const inferred = sentence(page, 2, "the next backups");
        expect(await inferred.locator("[data-slot=provenance-mark]").getAttribute("data-state")).toBe(
          "inferred",
        );
        expect(await inferred.textContent()).not.toContain("[inferred]");

        await ask(
          page,
          "Ask a follow-up",
          "Which node is demo-web on, by the roster and by live state?",
          3,
        );
        const row = sentence(page, 3, "in the roster");
        expect(await row.textContent()).not.toContain("differs");
        const mark = row.getByRole("button", { name: /sources disagree/i });
        await mark.waitFor();
        await settle();
        await shot("provenance-marks");

        await mark.click();
        const view = page.locator("[data-slot=sources-disagree]");
        await view.waitFor();
        const sides = view.locator("[data-slot=disagreement-side]");
        expect(await sides.count()).toBe(2);
        expect(await sides.nth(0).getAttribute("data-followed")).toBe("true");
        expect(await sides.nth(0).textContent()).toContain("Live state, followed");
        expect(await sides.nth(1).textContent()).not.toContain("Live state, followed");
        expect(await sides.nth(1).textContent()).toContain("The roster places demo-web on node-b.");
        await settle();
        await shot("provenance-disagreement");
        await page.keyboard.press("Escape");
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
