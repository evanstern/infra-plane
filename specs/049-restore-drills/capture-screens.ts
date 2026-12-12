// Captures the restore-drill screens (spec 049, T007): the Drills section of a VM's Backups tab in
// light and dark, and a finished drill plan. Written to specs/049-restore-drills/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store, the fake hypervisor and the fake drill target (apps/server/test/harness.ts), and
// serves the built web bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/049-restore-drills/capture-screens.ts"], testTimeout: 300000 },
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
import { createFakeDrillTarget } from "../../packages/drill-fake/src/index.js";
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
      ],
      backups: [
        { vmid: 9001, ageHours: 6, sizeBytes: 4 * GiB, verification: "ok" },
        { vmid: 9002, ageHours: 60, sizeBytes: 12 * GiB, verification: "ok" },
      ],
    },
  });
  let seenCsrf = "";
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const h = await startHarness({
    hypervisor,
    drillPort: createFakeDrillTarget({ fallback: "passes" }),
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

  // One finished drill on vm 9001: planned, approved, applied.
  const created = await api("POST", "/api/plans", { action: "drill.run", vmid: 9001 });
  expect(created.status).toBe(201);
  const plan = (await created.json()) as { id: string; version: number };
  expect((await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, { planVersion: plan.version })).status).toBe(200);
  const applied = await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, { waitSec: 20 });
  expect(((await applied.json()) as { status: string }).status).toBe("applied");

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

      // 1. The Drills section on the Backups tab, with its proof "by drill".
      await page.goto(`${origin}/estate/vms/9001/backups`);
      const section = page.getByRole("region", { name: "Drills" });
      await section.waitFor();
      await section.locator("[data-slot=status-badge]").first().waitFor();
      await settle();
      await page.screenshot({ path: join(outDir, `drills-section-1440-${scheme}.png`), fullPage: true });

      // 2. The finished drill plan.
      if (scheme === "light") {
        await page.goto(`${origin}/plans/${encodeURIComponent(plan.id)}`);
        await page.getByLabel("Plan status: applied").waitFor();
        await settle();
        await page.screenshot({ path: join(outDir, "drill-plan-1440-light.png"), fullPage: true });
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
