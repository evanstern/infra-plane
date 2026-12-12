// Captures the weekly digest screens (spec 054, T008): the Agents page with the Reports section
// (empty, with the suggested weekly schedule; then with a digest), the report page, and the Timeline
// row, at 1440 px and 390 px, light and dark. Written to specs/054-weekly-digest/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store and the fake hypervisor (apps/server/test/harness.ts), seeds plans, a snapshot and
// backups so the sections have facts, writes a digest through the API with a scripted model that
// cites the first facts of each section, and serves the built web bundle on a local port.
// Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/054-weekly-digest/capture-screens.ts"], testTimeout: 300000 },
//   });
//   EOF2
//   pnpm exec vitest run --config vitest.capture.config.ts; rm vitest.capture.config.ts
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { Readable } from "node:stream";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import type { LlmProviderPort, WebRequestHandler } from "../../packages/core/src/index.js";
import { createFakeHypervisor } from "../../packages/hypervisor-fake/src/index.js";
import { createFakeLlm } from "../../packages/llm-fake/src/index.js";
import { ORIGIN, signIn, startHarness } from "../../apps/server/test/harness.js";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");
const GiB = 1024 ** 3;

/** A model that writes one sentence per section, citing the first two handles it was shown. */
const scriptedModel = (): LlmProviderPort => {
  const base = createFakeLlm();
  return {
    ...base,
    complete: async (req) => {
      const prompt = req.messages.map((m) => m.content).join("\n");
      const section = /Section: ([A-Za-z]+)\./.exec(prompt)?.[1] ?? "This section";
      const handles = [...prompt.matchAll(/\[(S\d+)\]/g)].map((m) => m[1] as string).slice(0, 2);
      if (handles.length === 0) return "I do not know.";
      return `${section}: ${handles.length} notable items this week ${handles.map((x) => `[${x}]`).join("")}.`;
    },
  };
};

it("captures the screens", async () => {
  const hypervisor = createFakeHypervisor({
    seed: {
      nodes: [{ name: "node-example-01", status: "online" }],
      vms: [
        { vmid: 9001, name: "vm-example-01", node: "node-example-01", status: "running", cpuCount: 2, memoryMax: 2 * GiB, diskMax: 20 * GiB },
        { vmid: 9002, name: "vm-example-02", node: "node-example-01", status: "running", cpuCount: 4, memoryMax: 8 * GiB, diskMax: 100 * GiB },
        { vmid: 9003, name: "vm-example-03", node: "node-example-01", status: "running", cpuCount: 2, memoryMax: 4 * GiB, diskMax: 50 * GiB },
        { vmid: 9004, name: "vm-example-04", node: "node-example-01", status: "stopped", cpuCount: 2, memoryMax: 4 * GiB, diskMax: 50 * GiB },
      ],
      backups: [
        { vmid: 9001, ageHours: 6, sizeBytes: 4 * GiB, verification: "ok" },
        { vmid: 9002, ageHours: 60, sizeBytes: 12 * GiB, verification: "failed" },
      ],
    },
  });
  let seenCsrf = "";
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const h = await startHarness({
    hypervisor,
    qa: {
      llm: scriptedModel(),
      sources: [],
      sourceDeadlineMs: 500,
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

  // Facts for the sections: two applied plans (reboot, snapshot), one plan left pending, and the
  // backups above (one failed verification, three VMs with no verified backup).
  const applied = async (body: unknown) => {
    const made = await api("POST", "/api/plans", body);
    expect(made.status).toBeLessThan(300);
    const plan = (await made.json()) as { id: string; version: number };
    const id = encodeURIComponent(plan.id);
    expect((await api("POST", `/api/plans/${id}/approve`, { planVersion: plan.version })).status).toBe(200);
    expect((await api("POST", `/api/plans/${id}/apply`, {})).status).toBeLessThan(300);
    await h.gate.idle();
  };
  await applied({ action: "vm.reboot", vmid: 9001, params: {} });
  await applied({ action: "snapshot.create", vmid: 9003, params: { name: "before-upgrade" } });
  expect((await api("POST", "/api/plans", { action: "vm.reboot", vmid: 9002, params: {} })).status).toBeLessThan(300);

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
  let reportId = "";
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
  try {
    // 1. Reports section with no digest yet, and the suggested weekly schedule.
    await eachVariant(async (page, shot, settle) => {
      await page.goto(`${origin}/agents`);
      await page.getByRole("heading", { name: "Reports", level: 2 }).waitFor();
      await page.locator("[data-slot=reports-empty]").waitFor();
      await page.locator("[data-slot=schedule-suggestion]").waitFor();
      await settle();
      await shot("agents-reports-empty");
    });

    // Write now, through the API: the browser's origin here is the local capture port, not the
    // configured public URL, so the app's origin check would refuse the button's request.
    const written = await api("POST", "/api/agents/reports", {});
    expect(written.status).toBe(201);
    reportId = ((await written.json()) as { id: string }).id;

    await eachVariant(async (page, shot, settle) => {
      // 2. The Agents page with the digest listed.
      await page.goto(`${origin}/agents`);
      await page.getByRole("table", { name: "Reports" }).waitFor();
      await settle();
      await shot("agents-reports");

      // 3. The report page: overviews with citation chips, facts with links, the note.
      await page.goto(`${origin}/agents/reports/${encodeURIComponent(reportId)}`);
      await page.getByRole("heading", { name: "Weekly digest", level: 1 }).waitFor();
      await page.locator("[data-slot=report-section]").first().waitFor();
      await settle();
      await shot("report");

      // 4. A citation chip opens its card and highlights the fact.
      const chip = page.locator("[data-slot=citation-chip]").first();
      if ((await chip.count()) > 0) {
        await chip.click();
        await page.locator("[data-slot=citation-popover]").waitFor();
        await page.waitForTimeout(300);
        await shot("report-citation");
        await page.keyboard.press("Escape");
      }

      // 5. The Timeline row "Weekly digest written".
      await page.goto(`${origin}/timeline`);
      await page.locator("[data-slot=timeline-row][data-kind='report.written']").first().waitFor();
      await settle();
      await shot("timeline-report");
    });
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
