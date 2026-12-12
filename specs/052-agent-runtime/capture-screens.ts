// Captures the agent-runtime screens (spec 052, T012): the Agents page, a run waiting on its plan,
// a completed run, the VM page with "Check this VM", and Settings > Agent runtimes, at 1440 px and
// 390 px, light and dark. Written to specs/052-agent-runtime/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store, the fake hypervisor and the scripted fake agent runtime
// (apps/server/test/harness.ts), drives the runs by calling the follower's tick, and serves the
// built web bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/052-agent-runtime/capture-screens.ts"], testTimeout: 300000 },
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
import { ORIGIN, signIn, startHarness } from "../../apps/server/test/harness.js";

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
  // The demo's runtime, configured the way the server does at start-up.
  await h.agent.agentRuntimes.ensure("system", { name: "demo-agent", kind: "fake" });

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

  const task = (name: string, vmid: number) =>
    `Check VM ${name} (vmid ${vmid}). Read its state, its snapshots, its backups and its recent timeline, and report what you find. Propose a plan only if a change is needed.`;
  const start = async (name: string, vmid: number): Promise<{ id: string }> => {
    const res = await api("POST", "/api/agents/runs", { task: task(name, vmid), contextIds: [`vm:${vmid}`] });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string };
  };
  const view = async (id: string) =>
    (await (await api("GET", `/api/agents/runs/${encodeURIComponent(id)}`)).json()) as {
      state: string;
      planIds: string[];
    };
  const pollUntil = async (id: string, state: string) => {
    for (let i = 0; i < 20; i++) {
      if ((await view(id)).state === state) return;
      await h.agent.agentRuns.poll();
    }
    throw new Error(`run ${id} never reached ${state}`);
  };

  // A completed run: its plan is proposed, approved by the operator, and the agent finishes.
  const done = await start("vm-example-02", 9002);
  await pollUntil(done.id, "input-required");
  const planId = (await view(done.id)).planIds[0] as string;
  const plan = (await (await api("GET", `/api/plans/${encodeURIComponent(planId)}`)).json()) as { version: number };
  expect((await api("POST", `/api/plans/${encodeURIComponent(planId)}/approve`, { planVersion: plan.version })).status).toBeLessThan(300);
  await pollUntil(done.id, "completed");
  // A canceled run, a run still working, and the run that waits on its plan (the newest of the
  // waiting ones, so it also shows in the Inbox).
  const canceled = await start("vm-example-04", 9004);
  expect((await api("POST", `/api/agents/runs/${encodeURIComponent(canceled.id)}/cancel`)).status).toBe(200);
  const waiting = await start("vm-example-01", 9001);
  await pollUntil(waiting.id, "input-required");
  const working = await start("vm-example-03", 9003);
  await h.agent.agentRuns.poll();
  expect(["submitted", "working"]).toContain((await view(working.id)).state);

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

        // 1. The Agents page: five runs in five states, newest first.
        await page.goto(`${origin}/agents`);
        await page.getByRole("heading", { name: "Agents", level: 1 }).waitFor();
        await page.getByRole("table", { name: "Runs" }).waitFor();
        await settle();
        await shot("agents");

        // 2. A run waiting on plan approval: tool rows, the plan link and the notice.
        await page.goto(`${origin}/agents/runs/${encodeURIComponent(waiting.id)}`);
        await page.getByRole("heading", { name: "Agent run", level: 1 }).waitFor();
        await page.locator("[data-slot=run-waiting]").waitFor();
        await settle();
        await shot("run-waiting");

        // 3. A completed run.
        await page.goto(`${origin}/agents/runs/${encodeURIComponent(done.id)}`);
        await page.getByRole("heading", { name: "Agent run", level: 1 }).waitFor();
        await page.locator("header [data-slot=status-badge]", { hasText: "completed" }).waitFor();
        await settle();
        await shot("run-completed");

        // 4. The VM page with "Check this VM" and its mark.
        await page.goto(`${origin}/estate/vms/9001`);
        await page.getByRole("button", { name: "Check this VM" }).waitFor();
        await settle();
        await shot("vm-check");

        // 5. Settings > Agent runtimes.
        await page.goto(`${origin}/settings`);
        await page.getByRole("table", { name: "Agent runtimes" }).waitFor();
        await settle();
        await shot("settings-runtimes");

        // 6. The Inbox item of the waiting run, with its evidence body.
        await page.goto(`${origin}/inbox/${encodeURIComponent(`run.waiting:${waiting.id}`)}`);
        await page.getByRole("region", { name: "The run" }).waitFor();
        await settle();
        await shot("inbox-run-waiting");
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
