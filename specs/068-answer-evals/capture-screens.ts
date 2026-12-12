// Captures the answer-quality screens (spec 068, T009): Settings > Answer quality with no run yet,
// with a finished run of the demo set and its case table, and after a second run in which a
// required source was dropped (a failed case and a trend that moved), at 1440 px and 390 px, light
// and dark. Written to specs/068-answer-evals/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store and the fake hypervisor (apps/server/test/harness.ts) with the scripted demo
// model and the demo document source, starts the runs through the API, and serves the built web
// bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/068-answer-evals/capture-screens.ts"], testTimeout: 300000 },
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
  let seenCsrf = "";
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
          seenCsrf = (await context.csrfToken()) ?? seenCsrf;
          return inner(request, context);
        };
      },
    },
  });

  const signed = await signIn(h, "operator@example.internal");
  if (!signed.cookie) throw new Error("no session cookie");
  const cookie = `ip_session=${signed.cookie}`;
  await h.app.request("/inbox", { headers: { cookie } });
  const csrf = seenCsrf;
  expect(csrf).not.toBe("");
  const api = (method: string, path: string, body?: unknown) =>
    h.app.request(path, {
      method,
      headers: { cookie, origin: ORIGIN, "x-csrf-token": csrf, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const runDemo = async (): Promise<string> => {
    const started = await api("POST", "/api/evals/runs", { set: "demo" });
    expect(started.status).toBe(202);
    const id = ((await started.json()) as { runId: string }).runId;
    for (let i = 0; i < 300; i++) {
      const got = (await (await api("GET", `/api/evals/runs/${encodeURIComponent(id)}`)).json()) as {
        state: string;
      };
      if (got.state !== "running") return id;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("the run did not finish");
  };

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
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
  const eachVariant = async (
    run: (page: Page, shot: (name: string) => Promise<unknown>, settle: () => Promise<void>) => Promise<void>,
  ) => {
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
        await run(page, shot, settle);
        await context.close();
      }
    }
  };
  const card = (page: Page) => page.locator("main").getByRole("heading", { name: "Answer quality", level: 2 });
  try {
    // 1. The sets on offer, no run yet.
    await eachVariant(async (page, shot, settle) => {
      await page.goto(`${origin}/settings`);
      await card(page).waitFor();
      await page.locator("[data-slot=eval-runs-empty]").waitFor();
      await settle();
      await shot("answer-quality-empty");
    });

    // 2. A finished run: the rates, the trend and the case table.
    await runDemo();
    await eachVariant(async (page, shot, settle) => {
      await page.goto(`${origin}/settings`);
      await page.locator("[data-slot=eval-run][data-state=finished]").first().waitFor();
      await page.getByRole("button", { name: /^Cases of the run/ }).first().click();
      await page.getByRole("table", { name: "Cases of the run" }).waitFor();
      await settle();
      await shot("answer-quality-run");
    });

    // 3. A second run after a required source went missing: a failed case, a lower rate, a trend.
    docs.removeItem("runbook");
    await runDemo();
    await eachVariant(async (page, shot, settle) => {
      await page.goto(`${origin}/settings`);
      await page.locator("[data-slot=eval-run][data-state=finished]").nth(1).waitFor();
      await page.getByRole("button", { name: /^Cases of the run/ }).first().click();
      await page.locator("[data-slot=eval-case][data-passed=false]").first().waitFor();
      await settle();
      await shot("answer-quality-regression");
    });
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
