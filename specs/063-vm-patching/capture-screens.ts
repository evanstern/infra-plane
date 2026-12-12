// Captures the patching screens (spec 063, T005): the hygiene section of the Health tab with its
// patch buttons, a pending host.patch plan page with the package list, and a finished plan that
// offers "Plan a reboot". Written to specs/063-vm-patching/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store, the fake hypervisor and the demo host fakes (IP_HYGIENE=fake: the facts and
// host-actions ports over the same fake hosts, as apps/server/src/host-wiring.ts builds them),
// and serves the built web bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/063-vm-patching/capture-screens.ts"], testTimeout: 300000 },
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
import { createHostFactsStore, type WebRequestHandler } from "../../packages/core/src/index.js";
import { createDemoHostActions, createDemoHostFacts } from "../../packages/host-fake/src/index.js";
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
      ],
      backups: [
        { vmid: 9001, ageHours: 6, sizeBytes: 4 * GiB, verification: "ok" },
        { vmid: 9002, ageHours: 60, sizeBytes: 12 * GiB, verification: "ok" },
      ],
    },
  });
  let seenCsrf = "";
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const facts = createDemoHostFacts();
  const actions = createDemoHostActions({ facts });
  const h = await startHarness({
    hypervisor,
    hygienePort: facts,
    hostActionsPort: actions,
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

  const post = async (path: string, body: unknown) => {
    const r = await api("POST", path, body);
    return (await r.json()) as { id: string; version: number; status: string };
  };
  const planPatch = async (vmid: number, scope: "security" | "all") => {
    const created = await api("POST", "/api/plans", { action: "host.patch", vmid, params: { scope } });
    expect(created.status).toBe(201);
    return (await created.json()) as { id: string; version: number };
  };

  // What a collection job stores: one good collection for each demo host.
  const records = createHostFactsStore(h.store);
  for (const entity of ["vm:9001", "vm:9002"]) {
    const collected = await facts.collect({ entity }, new Date(Date.now() + 60_000));
    await records.append(entity, { at: new Date(), error: null, facts: collected });
  }

  // Plan 1: security updates on vm 9001, left pending (the package list and the safety snapshot step).
  const pending = await planPatch(9001, "security");

  // Plan 2: every update on vm 9002, approved and applied; the kernel needs a reboot afterwards.
  const done = await planPatch(9002, "all");
  const enc = encodeURIComponent(done.id);
  expect((await api("POST", `/api/plans/${enc}/approve`, { planVersion: done.version })).status).toBe(200);
  const applied = await post(`/api/plans/${enc}/apply`, { waitSec: 20 });
  expect(applied.status).toBe("applied");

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
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        colorScheme: scheme,
      });
      await context.addCookies([{ name: "ip_session", value: signed.cookie, url: origin }]);
      const page = await context.newPage();
      const settle = async () => {
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(400);
      };

      // 1. The hygiene section on vm 9001's Health tab, with the patch buttons.
      await page.goto(`${origin}/estate/vms/9001/health`);
      const section = page.getByRole("region", { name: "Host hygiene" });
      await section.getByRole("button", { name: "Plan security updates" }).waitFor();
      await settle();
      await page.screenshot({ path: join(outDir, `hygiene-patch-buttons-1440-${scheme}.png`), fullPage: true });

      if (scheme === "light") {
        // 2. The pending host.patch plan: scope, package list, the safety snapshot step first.
        await page.goto(`${origin}/plans/${encodeURIComponent(pending.id)}`);
        await page.getByRole("table", { name: "Packages to update" }).waitFor();
        await settle();
        await page.screenshot({ path: join(outDir, "patch-plan-packages-1440-light.png"), fullPage: true });

        // 3. The finished plan on vm 9002: the result and "Plan a reboot".
        await page.goto(`${origin}/plans/${encodeURIComponent(done.id)}`);
        await page.getByRole("button", { name: "Plan a reboot" }).waitFor();
        await settle();
        await page.screenshot({ path: join(outDir, "patch-plan-reboot-1440-light.png"), fullPage: true });
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
