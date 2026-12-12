// Captures the investigator screens (spec 053, T010): a run's page with its hypotheses, the
// runbook it loaded, its tool rows and the plan it waits on; an Inbox item with Investigate and
// its "starts a run" mark; and Settings > Agent runtimes with the Role choice and each runtime's
// role. At 1440 px and 390 px, light and dark. Written to specs/053-investigator/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store, the fake hypervisor, a scripted document source holding a placeholder runbook
// and the scripted fake agent runtimes (apps/server/test/harness.ts), and drives the run by
// calling the follower's tick. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/053-investigator/capture-screens.ts"], testTimeout: 300000 },
//   });
//   EOF2
//   pnpm exec vitest run --config vitest.capture.config.ts; rm vitest.capture.config.ts
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { Readable } from "node:stream";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import type { WebRequestHandler } from "../../packages/core/src/index.js";
import { createFakeHypervisor } from "../../packages/hypervisor-fake/src/index.js";
import { createFakeSource } from "../../packages/source-fake/src/index.js";
import { ORIGIN, signIn, startHarness } from "../../apps/server/test/harness.js";
import { qaFixture } from "../../apps/server/test/qa-support.js";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");
const GiB = 1024 ** 3;

it("captures the screens", async () => {
  const hypervisor = createFakeHypervisor({
    seed: {
      nodes: [{ name: "node-example-01", status: "online" }],
      vms: [
        { vmid: 9001, name: "vm-example-01", node: "node-example-01", status: "running", cpuCount: 2, memoryMax: 2 * GiB, diskMax: 20 * GiB },
        { vmid: 9002, name: "vm-example-02", node: "node-example-01", status: "running", cpuCount: 4, memoryMax: 8 * GiB, diskMax: 100 * GiB },
      ],
      backups: [
        { vmid: 9001, ageHours: 6, sizeBytes: 4 * GiB, verification: "ok" },
        { vmid: 9002, ageHours: 60, sizeBytes: 12 * GiB, verification: "failed" },
      ],
    },
  });
  // A document source with one placeholder runbook; the investigator finds and loads it.
  const fixture = qaFixture();
  const docs = createFakeSource({
    name: "docs",
    items: [
      {
        id: "runbook-backup-verification",
        title: "Runbook: a backup failed verification",
        locator: "runbooks/backup-verification.md",
        content:
          "Check the newest backup of the VM first. If verification failed, take a fresh backup and verify it before anything else.",
      },
    ],
  });
  let seenCsrf = "";
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const h = await startHarness({
    hypervisor,
    qa: { ...fixture.qa, sources: [docs, fixture.live] },
    agentRuntime: "fake",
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
  // The demo's two runtimes, configured the way the server does at start-up.
  await h.agent.agentRuntimes.ensure("system", { name: "demo-agent", kind: "fake" });
  await h.agent.agentRuntimes.ensure("system", {
    name: "demo-investigator",
    kind: "fake",
    role: "investigator",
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

  const SUBJECT = "backup.verification-failed:vm:9002";
  const started = await api("POST", "/api/agents/investigations", { subject: SUBJECT });
  expect(started.status).toBe(201);
  const run = (await started.json()) as { id: string };
  const view = async (id: string) =>
    (await (await api("GET", `/api/agents/runs/${encodeURIComponent(id)}`)).json()) as {
      state: string;
    };
  for (let i = 0; ; i++) {
    if ((await view(run.id)).state === "input-required") break;
    if (i >= 40) throw new Error("the investigation never paused on its plan");
    await h.agent.agentRuns.poll();
  }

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
  try {
    for (const scheme of ["light", "dark"] as const) {
      for (const width of [1440, 390] as const) {
        const context = await browser.newContext({
          viewport: { width, height: width === 1440 ? 900 : 844 },
          deviceScaleFactor: 1,
          colorScheme: scheme,
        });
        await context.addCookies([{ name: "ip_session", value: signed.cookie, url: origin }]);
        const page = await context.newPage();
        const shot = (name: string) =>
          page.screenshot({ path: join(outDir, `${name}-${width}-${scheme}.png`), fullPage: true });
        const settle = async () => {
          await page.waitForLoadState("networkidle");
          await page.waitForTimeout(400);
        };

        // 1. The investigation: kind, subject, hypotheses, the runbook loaded, tool rows with the
        //    outside-source label, and the plan the run waits on.
        await page.goto(`${origin}/agents/runs/${encodeURIComponent(run.id)}`);
        await page.getByRole("heading", { name: "Agent run", level: 1 }).waitFor();
        await page.locator("[data-slot=run-waiting]").waitFor();
        await page.locator("[data-slot=hypothesis]").first().waitFor();
        await page.locator("[data-slot=runbook-loaded]").first().waitFor();
        await settle();
        await shot("run-investigation");

        // 2. An Inbox item of an alert kind, with Investigate and its mark.
        await page.goto(`${origin}/inbox/${encodeURIComponent(SUBJECT)}`);
        await page.getByRole("button", { name: "Investigate" }).waitFor();
        await settle();
        await shot("inbox-investigate");

        // 3. Settings > Agent runtimes: the Role choice and each runtime's role.
        await page.goto(`${origin}/settings`);
        await page.getByRole("table", { name: "Agent runtimes" }).waitFor();
        await page.getByLabel("Role").waitFor();
        await settle();
        await shot("settings-role");

        // 4. The Agents page with the kind column.
        await page.goto(`${origin}/agents`);
        await page.getByRole("table", { name: "Runs" }).waitFor();
        await settle();
        await shot("agents-kind");
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
