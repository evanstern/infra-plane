// Captures the Ask screen with plan blocks and a record Confirmation (spec 040, T010). Adapted from
// specs/039-display-blocks-phase-1/capture-screens.mjs.
// Serves the built web bundle (pnpm --filter @infra-plane/web build) on a local port and answers
// the /api/qa and /api/plans reads from the page with stored conversations (the reload path). No
// server, store or model is involved; the page is the real Ask screen.
// Usage: node specs/040-plans-and-records-in-chat/capture-screens.mjs
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "../../apps/web");
const clientDir = join(web, "build/client");
const { createWebHandler } = await import(pathToFileURL(join(web, "build/server/index.js")).href);
const handle = createWebHandler();
const { chromium } = createRequire("/opt/node-tools/")("playwright");


const CID = "urn:infra-plane:conversation:demo-1";
const operator = { kind: "operator", subject: "sub-1", issuer: "https://issuer.example.internal" };
const asOf = "2026-12-10T10:00:05.000Z";
const inMinutes = (m) => new Date(Date.now() + m * 60_000).toISOString();
const planTarget = { vmid: 9001, name: "vm-example-01", node: "node-example-01" };
const planBase = (planId, title, action) => ({
  planId, version: 1, status: "pending", action, title, target: planTarget, destructive: false,
  planPath: `/plans/${planId}`,
});
const rawChange = {
  action: "vm.reboot", params: {}, steps: [{ index: 0, kind: "vm.reboot", params: {} }],
  command: "qm reboot 9001",
};
const full = {
  variant: "full", ...planBase("plan-example-0041", "Reboot vm-example-01", "vm.reboot"),
  expectedResult: "The VM restarts and is running again.",
  steps: [{ index: 0, kind: "vm.reboot" }], expiresAt: inMinutes(12),
  proposedBy: operator, via: "assistant", rawChange,
};
const row = {
  variant: "row", ...planBase("plan-example-0042", "Create a snapshot of vm-example-02", "snapshot.create"),
  target: { vmid: 9002, name: "vm-example-02", node: "node-example-01" },
};
const compact = {
  variant: "compact", ...planBase("plan-example-0043", "Roll back vm-example-03", "snapshot.rollback"),
  target: { vmid: 9003, name: "vm-example-03", node: "node-example-01" }, destructive: true,
  loss: "Everything since snapshot before-upgrade is lost, except the safety snapshot taken first.",
};
const planPart = (id, payload) => ({
  id: `display-${id}`, handle: null, kind: "plan", caption: payload.title, cap: null,
  fallbackText: payload.title, asOf, openFullSize: payload.planPath, payload,
});
const planDetail = {
  id: "plan-example-0041", version: 1, createdAt: asOf, action: "vm.reboot",
  target: { adapter: "fake", ...planTarget }, vmid: 9001, params: {}, requestedBy: operator,
  fingerprint: { status: "running", node: "node-example-01", name: "vm-example-01", lock: null,
    configDigest: "9f2c41ab77d0e1c3", targetCounter: 12, snapshotPresent: null },
  steps: [{ index: 0, kind: "vm.reboot", params: {}, status: "pending", taskRef: null, startedAt: null, endedAt: null, message: null }],
  destructive: false, expectedResult: "The VM restarts and is running again.", status: "pending",
  expiresAt: full.expiresAt, updatedAt: asOf, approvalId: null, outcome: null, outcomeMessage: null,
  approval: null, rawChange, trail: [],
};
const confirmation = {
  id: "confirmation-example-1", operation: "snooze_item",
  summary: "Snooze 2 inbox items until Monday 09:00?",
  records: [
    { kind: "inbox-item", id: "item:drift", label: "reverse-proxy compose file differs from the repo", state: "drifted" },
    { kind: "inbox-item", id: "item:cert", label: "certificate expires in 12 days" },
  ],
  reasonRequired: true, state: "pending", expiresAt: inMinutes(14), reason: null, canUndo: false, settledAt: null,
};
const settledConfirmation = { ...confirmation, state: "confirmed", reason: "noisy while the proxy is migrated", canUndo: true, settledAt: asOf };
const answerOf = (question, text, extra) => ({
  answerId: "ans-1", conversationId: CID, turn: 1, actor: operator,
  asked: "2026-12-10T10:00:00.000Z", question, state: "answered",
  sources: { searched: ["hypervisor"], timedOut: [], failed: [] },
  sentences: [{ index: 0, text, uncited: true, heading: false, citations: [] }],
  retracted: false, abstain: null, level3: "finished",
  finishedAt: "2026-12-10T10:00:08.000Z", cutOff: false, ...extra,
});
const scenarios = {
  "plan-block": answerOf("Reboot vm-example-01.", "I proposed a reboot of vm-example-01. Review the plan below.", { displays: [planPart(1, full)] }),
  "plan-turn": answerOf("Reboot vm-example-01, snapshot vm-example-02 and roll back vm-example-03.", "I proposed three plans. Approval is yours.", {
    displays: [planPart(1, full), planPart(2, row), planPart(3, compact)],
  }),
  "confirmation": answerOf("Snooze the drift and certificate items until Monday.", "I can snooze those two items. It writes only infra-plane's own records.", { confirmation }),
};
const summaryOf = (answer) => ({
  conversationId: CID, actor: operator, started: answer.asked, lastTurnAt: answer.finishedAt,
  turnCount: 1, firstQuestion: answer.question, running: false,
});
const MIME = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };

const ctx = {
  identity: async () => ({ subject: "sub-1", issuer: "https://issuer.example.internal", displayName: "Ada Operator" }),
  csrfToken: async () => "csrf-demo",
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const file = join(clientDir, url.pathname);
  if (url.pathname !== "/" && file.startsWith(clientDir) && existsSync(file) && statSync(file).isFile()) {
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
    return;
  }
  const r = await handle(new Request(`http://localhost${req.url}`), ctx);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

const outDir = join(here, "screens");
const browser = await chromium.launch();
/** Opens the conversation of a scenario in a fresh page. */
const open = async (browserContext, scenario) => {
  const answer = scenarios[scenario];
  const page = await browserContext.newPage();
  await page.route("**/api/plans/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "GET" && path === "/api/plans/plan-example-0041") return route.fulfill({ json: planDetail });
    if (route.request().method() === "GET" && path === "/api/plans/plan-example-0042") {
      return route.fulfill({ json: { ...planDetail, id: "plan-example-0042", action: "snapshot.create", vmid: 9002,
        target: { adapter: "fake", vmid: 9002, name: "vm-example-02", node: "node-example-01" },
        params: { name: "before-change" }, steps: [{ ...planDetail.steps[0], kind: "snapshot.create", params: { name: "before-change" } }],
        rawChange: { action: "snapshot.create", params: { name: "before-change" }, steps: [{ index: 0, kind: "snapshot.create", params: { name: "before-change" } }] } } });
    }
    return route.fulfill({ status: 404, json: { code: "not-found", message: "none" } });
  });
  await page.route("**/api/qa/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "POST" && path.endsWith("/confirm")) return route.fulfill({ json: settledConfirmation });
    const body = path.endsWith("/freshness") ? null
      : path === "/api/qa/conversations" ? { items: [summaryOf(answer)], nextCursor: null }
      : { ...summaryOf(answer), turns: [answer] };
    return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { code: "not-found", message: "none" } });
  });
  await page.goto(`${origin}/ask/${encodeURIComponent(CID)}`);
  await page.locator("[data-slot=turn]").first().waitFor();
  return page;
};
try {
  for (const [vw, vh] of [[1280, 1000], [390, 1500]]) {
    for (const scheme of ["light", "dark"]) {
      const shot = async (page, name) => {
        await page.waitForTimeout(250);
        await page.screenshot({ path: join(outDir, `${name}-${vw}-${scheme}.png`) });
      };
      const newCtx = () => browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, colorScheme: scheme });

      let c = await newCtx();
      let page = await open(c, "plan-block");
      await page.getByRole("button", { name: /^Approve/ }).waitFor();
      await shot(page, "plan-block-guard-closed");
      await page.getByText("The raw change", { exact: true }).click();
      await page.getByRole("button", { name: /^Approve/ }).isEnabled();
      await shot(page, "plan-block-raw-opened");
      await c.close();

      c = await newCtx();
      page = await open(c, "plan-turn");
      await page.getByRole("button", { name: /^Open plan-example-0042/ }).waitFor();
      await shot(page, "plan-turn-full-row-compact");
      await c.close();

      c = await newCtx();
      page = await open(c, "confirmation");
      await page.getByRole("button", { name: "Confirm" }).waitFor();
      await shot(page, "confirmation-pending");
      await page.getByLabel("Reason, kept in the audit log").fill("noisy while the proxy is migrated");
      await page.getByRole("button", { name: "Confirm" }).click();
      await page.getByRole("button", { name: "Undo" }).waitFor();
      await shot(page, "confirmation-settled-undo");
      await c.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
