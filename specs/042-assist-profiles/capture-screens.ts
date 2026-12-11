// Captures the assist-profile screens (spec 042, T011): the panel on the Inbox and on a VM page with
// "Tools here" expanded, and a ui.filter on the Timeline with its view action line, at 1440 px docked
// and 390 px sheet, light and dark. Written to specs/042-assist-profiles/screens/.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store and the fake hypervisor (apps/server/test/harness.ts), a scripted fake model that
// calls ui_filter, and serves the built web bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/042-assist-profiles/capture-screens.ts"], testTimeout: 300000 },
//   });
//   EOF
//   pnpm exec vitest run --config vitest.capture.config.ts; rm vitest.capture.config.ts
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import type { WebRequestHandler } from "../../packages/core/src/index.js";
import { createFakeHypervisor } from "../../packages/hypervisor-fake/src/index.js";
import { ORIGIN, signIn, startHarness } from "../../apps/server/test/harness.js";
import { qaFixture } from "../../apps/server/test/qa-support.js";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire("/opt/node-tools/")("playwright");
const GiB = 1024 ** 3;

const QUESTION = "Only show the changes to vm:9001. How long do restores take?";

it("captures the screens", async () => {
  const fixture = qaFixture(
    {
      // The fake model's step counter runs across turns: one filter call, then done, for each of
      // the four turns this script asks (two widths, two colour schemes).
      toolScript: Array.from({ length: 4 }, () => [
        [{ name: "ui_filter", arguments: { field: "entity", value: "vm:9001" } }],
        [],
      ]).flat(),
    },
    { maxTurns: 20 },
  );
  const hypervisor = createFakeHypervisor({
    seed: {
      nodes: [{ name: "node-example-01", status: "online" }],
      vms: [
        { vmid: 9001, name: "vm-example-01", node: "node-example-01", status: "running", cpuCount: 2, memoryMax: 2 * GiB, diskMax: 20 * GiB },
        { vmid: 9002, name: "vm-example-02", node: "node-example-01", status: "running", cpuCount: 4, memoryMax: 8 * GiB, diskMax: 100 * GiB },
        { vmid: 9003, name: "vm-example-03", node: "node-example-01", status: "running", cpuCount: 2, memoryMax: 4 * GiB, diskMax: 50 * GiB },
      ],
      backups: [
        { vmid: 9001, ageHours: 6, sizeBytes: 4 * GiB, verification: "ok" },
        { vmid: 9002, ageHours: 60, sizeBytes: 12 * GiB, verification: "failed" },
      ],
    },
  });
  // The built web handler, wrapped to learn the session's CSRF token from the load context.
  let seenCsrf = "";
  const webBuild = join(here, "../../apps/web/build/server/index.js");
  const h = await startHarness({
    hypervisor,
    qa: fixture.qa,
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
  // Changes for the Timeline and the Inbox: plans proposed on two VMs.
  expect((await api("POST", "/api/plans", { action: "vm.reboot", vmid: 9001 })).status).toBeLessThan(300);
  expect((await api("POST", "/api/plans", { action: "snapshot.create", vmid: 9002, params: { name: "before-upgrade" } })).status).toBeLessThan(300);
  expect((await api("POST", "/api/plans", { action: "vm.reboot", vmid: 9003 })).status).toBeLessThan(300);

  // A node:http bridge to the app's fetch, streaming bodies through (the backups event stream).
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
  try {
    for (const scheme of ["light", "dark"] as const) {
      for (const width of [1440, 390] as const) {
        const context = await browser.newContext({
          viewport: { width, height: width === 1440 ? 900 : 844 },
          deviceScaleFactor: 1,
          colorScheme: scheme,
        });
        await context.addCookies([{ name: "ip_session", value: signed.cookie, url: origin }]);
        await context.addInitScript(() => localStorage.setItem("ip-assistant-mode", "docked"));
        const page = await context.newPage();
        // The turn goes to the app as the browser would send it, with the app's own origin.
        await page.route("**/api/qa/turns", async (route) => {
          const req = route.request();
          const res = await h.app.request("/api/qa/turns", {
            method: "POST",
            headers: {
              cookie,
              origin: ORIGIN,
              "x-csrf-token": req.headers()["x-csrf-token"] ?? csrf,
              "content-type": "application/json",
            },
            body: req.postData() ?? "",
          });
          const text = await res.text();
          await route.fulfill({
            status: res.status,
            headers: { "content-type": res.headers.get("content-type") ?? "text/event-stream" },
            body: text,
          });
        });
        const panel = page.getByRole("complementary", { name: "Assistant" });
        const openPanel = async () => {
          await page.waitForLoadState("networkidle");
          await page.keyboard.press("Control+j");
          await panel.waitFor({ state: "visible" });
        };
        const expandTools = async () => {
          const bar = panel.locator("[data-slot=context-bar]");
          await bar.locator("[data-slot=tool-count]").filter({ hasText: /tools/ }).waitFor();
          await bar.getByRole("button").first().click();
          await bar.locator("[data-slot=profile-id]").waitFor();
        };
        const shot = (name: string) => page.screenshot({ path: join(outDir, `${name}-${width}-${scheme}.png`) });

        // 1. The Inbox, with Tools here expanded.
        await page.goto(`${origin}/inbox`);
        await page.getByRole("heading", { name: "Inbox", level: 1 }).waitFor();
        await openPanel();
        await expandTools();
        await shot("inbox-panel");

        // 2. A VM page, with Tools here expanded.
        await page.goto(`${origin}/estate/vms/9001`);
        await page.getByRole("heading", { name: "vm-example-01" }).first().waitFor();
        await openPanel();
        await expandTools();
        await shot("vm-panel");

        // 3. A ui.filter on the Timeline, with the view action line.
        await page.goto(`${origin}/timeline`);
        await page.getByRole("heading", { name: "Timeline", level: 1 }).waitFor();
        await openPanel();
        await panel.getByRole("textbox").fill(QUESTION);
        await panel.getByRole("textbox").press("Control+Enter");
        await panel.locator("[data-slot=view-action]").waitFor({ timeout: 15_000 }).catch(async (e) => {
          await shot("debug");
          console.log(await panel.innerText());
          throw e;
        });
        await panel.locator("[data-slot=turn][data-status=done]").waitFor({ timeout: 30_000 });
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(600);
        expect(new URL(page.url()).searchParams.get("entity")).toBe("vm:9001");
        await shot("timeline-filter");
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
