// Captures the knowledge-capture screens (spec 072, T010): the lesson draft editor and its
// confirmation with the exact entry, the settled line with Undo, the runbook change with its diff and
// the note about the forge, an abstained answer with its research item, and the Inbox item with its
// evidence, at 1440 px and 390 px, light and dark. Written to specs/072-knowledge-capture/screens/.
// It drives the same steps as e2e/capture.spec.ts through the real UI, so the selectors that spec
// uses are proven here.
//
// Not part of any test run: it needs a web build and a browser. It starts the real app over the
// in-memory store and the fake hypervisor (apps/server/test/harness.ts) with the demo sources
// (IP_FAKE_SOURCE=true, which wires the fake knowledge store and the fake forge) and the scripted demo model, and
// serves the built web bundle on a local port. Placeholders only.
//
//   pnpm --filter @infra-plane/web build
//   cd apps/server && cat > vitest.capture.config.ts <<'EOF2'
//   import { defineConfig } from "vitest/config";
//   export default defineConfig({
//     test: { include: ["../../specs/072-knowledge-capture/capture-screens.ts"], testTimeout: 300000 },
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

  const ANSWERED = "Which VMs are running on node-a, and where is the backup runbook?";
  const ABSTAINED = "What is the warranty on the coffee machine?";
  const turn = (page: Page) => page.locator("[data-slot=turn]").first();
  const ask = async (page: Page, question: string) => {
    await page.goto(`${origin}/ask`);
    await page.getByRole("heading", { name: "Ask", exact: true }).waitFor();
    await page.getByLabel("Ask a question").fill(question);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.waitForURL(/\/ask\/.+/);
    await page.waitForFunction(
      () => document.querySelector("[data-slot=turn]")?.getAttribute("data-status") === "done",
      undefined,
      { timeout: 40_000 },
    );
    await page.waitForFunction(
      () =>
        document.querySelectorAll("[data-slot=turn] [data-slot=citation-chip][data-state=checking]")
          .length === 0,
      undefined,
      { timeout: 40_000 },
    );
  };
  const choose = async (page: Page, kind: string) => {
    await page.locator("[data-slot=capture]").getByRole("button", { name: "Capture" }).click();
    await page.getByRole("menuitem", { name: kind }).click();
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
        const toBottom = () => page.locator("[data-slot=capture]").scrollIntoViewIfNeeded();

        // A lesson: the editor, the confirmation with the exact entry, the settled line with Undo.
        await ask(page, ANSWERED);
        await choose(page, "Lesson");
        const editor = page.getByRole("form", { name: /Edit the lesson draft/ });
        await editor.waitFor();
        await editor.getByLabel("Title").fill("Restores run on node-a");
        await settle();
        await toBottom();
        await shot("capture-lesson-editor");
        await editor.getByRole("button", { name: "Review" }).click();
        const confirmation = page.locator("[data-slot=capture] [data-slot=confirmation]");
        await confirmation.locator("[data-slot=confirmation-entry]").waitFor();
        expect(await confirmation.textContent()).toContain("Restores run on node-a");
        await settle();
        await toBottom();
        await shot("capture-lesson-confirm");
        await confirmation.getByRole("button", { name: "Confirm" }).click();
        await confirmation.locator("[data-slot=confirmation-urn]").waitFor();
        await confirmation.getByRole("button", { name: "Undo" }).waitFor();
        await settle();
        await toBottom();
        await shot("capture-lesson-settled");

        // A runbook change: the diff and the note, then the pull request link.
        await ask(page, ANSWERED);
        await choose(page, "Runbook change");
        const picker = page.getByRole("form", { name: "Choose the runbook file" });
        await picker.getByLabel("Repository").selectOption("example/infra");
        await picker.getByLabel("File path").fill("runbooks/demo-web.md");
        await settle();
        await toBottom();
        await shot("capture-runbook-picker");
        await picker.getByRole("button", { name: "Draft the change" }).click();
        const rb = page.getByRole("form", { name: /Edit the runbook change draft/ });
        await rb.waitFor();
        await rb.getByRole("button", { name: "Review" }).click();
        const diff = page.locator("[data-slot=capture] [data-slot=confirmation-diff]");
        await diff.waitFor();
        await settle();
        await toBottom();
        await shot("capture-runbook-diff");
        await page
          .locator("[data-slot=capture] [data-slot=confirmation]")
          .getByRole("button", { name: "Confirm" })
          .click();
        await page.locator("a[data-slot=confirmation-link]").waitFor();
        await settle();
        await toBottom();
        await shot("capture-runbook-settled");

        // An abstained answer opens a research item, which the Inbox shows with its evidence.
        await ask(page, ABSTAINED);
        await page.locator("[data-slot=abstain]").waitFor();
        expect(await page.locator("[data-slot=capture]").count()).toBe(0);
        await page.getByRole("button", { name: "Open a research item" }).click();
        await page.getByRole("link", { name: "See it in the inbox" }).waitFor();
        await settle();
        await shot("capture-research-abstain");
        await page.goto(`${origin}/inbox`);
        await page.getByRole("link", { name: /Research: What is the warranty on the coffee/ }).first().click();
        await page.locator("[data-slot=research-open]").waitFor();
        await settle();
        await shot("capture-research-inbox");
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
    await h.close();
  }
}, 300_000);
