// Captures the four phase 2 blocks (chart, stat, diff, diagram) in Ask at 1280 px (stored conversation, the
// reload path) and in the docked assistant panel (a streamed turn), light and dark (spec 041, T008). Adapted from specs/038-chat-tool-loop/capture-screens.mjs.
// Serves the built web bundle (pnpm --filter @infra-plane/web build) on a local port and answers
// the three /api/qa reads from the page with a stored conversation whose answer carries tool calls
// (the reload path, AnswerView.displays and toolCalls). No server, store or model is involved; the page is the
// real Ask screen. Usage: node specs/041-display-blocks-phase-2/capture-screens.mjs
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
const cite = (handle, source, title, snippet) => ({
  handle, source, title, snippet,
  ref: { locator: title, version: "live", url: null },
  updatedAt: "2026-12-10T10:00:00.000Z",
  kind: "live", level1: "pass", level2: "pass", level3: "supported", level3Reason: null,
});
const step = (callId, operation, args, state, durationMs, summary, handle, rawResult) => ({
  callId, operation, arguments: args, state, durationMs, summary, handle,
  ...(rawResult ? { rawResult } : {}),
});
const asOf = "2026-12-10T10:00:05.000Z";
const frame = (id, handle, caption, openFullSize) => ({ id, handle, caption, cap: null, fallbackText: caption, asOf, openFullSize });

const GiB = 1024 ** 3;
const pt = (d, v) => ({ t: `2026-12-${String(d).padStart(2, "0")}T00:00:00.000Z`, v });
const displays = [
  { ...frame("display-call-1", "S1", "Backup size of vm-example-01", "/backups"), kind: "chart", payload: {
    series: [
      { label: "Backup size", points: [pt(1, 10 * GiB), pt(2, 11 * GiB), pt(3, 12 * GiB), pt(4, 12 * GiB), pt(5, 6 * GiB)] },
      { label: "Week before", points: [pt(1, 9 * GiB), pt(2, 10 * GiB), pt(3, 10 * GiB), pt(4, 11 * GiB), pt(5, 11 * GiB)] },
    ],
    threshold: { label: "Quota", value: 20 * GiB }, unit: "bytes", lastValueText: `${6 * GiB} bytes`,
    table: { columns: [{ key: "t", label: "Time", type: "time" }, { key: "v", label: "Size (bytes)", type: "number" }],
      rows: [pt(4, 12 * GiB), pt(5, 6 * GiB)] } } },
  { ...frame("display-call-2", "S2", "VMs by state on node-example-01", null), kind: "stat", payload: { stats: [
    { label: "running", value: 7 }, { label: "stopped", value: 2 }, { label: "paused", value: 1 }, { label: "other", value: 1200 } ] } },
  { ...frame("display-call-3", "S3", "vm-example-01, then and now", "/vms/9001"), kind: "diff", payload: {
    left: { label: "vm-example-01 at 10:00", handle: "S3", asOf },
    right: { label: "vm-example-01 at 11:00", handle: "S4", asOf },
    lines: [
      { sign: "-", key: "status", value: "running", text: "- status: running" },
      { sign: "+", key: "status", value: "stopped", text: "+ status: stopped" },
      { sign: "-", key: "uptime", value: 86400, text: "- uptime: 86400" },
      { sign: "+", key: "uptime", value: 0, text: "+ uptime: 0" },
    ], unchanged: 11 } },
  { ...frame("display-call-4", "S4", "node-example-01 and its VMs", null), kind: "diagram", payload: {
    nodes: [
      { id: "n1", label: "node-example-01", kind: "node" },
      { id: "v1", label: "vm-example-01", kind: "vm", state: "running" },
      { id: "v2", label: "vm-example-02", kind: "vm", state: "stopped" },
      { id: "v3", label: "vm-example-03", kind: "vm", state: "paused" },
    ],
    edges: [{ from: "n1", to: "v1", label: "hosts" }, { from: "n1", to: "v2", label: "hosts" }, { from: "n1", to: "v3", label: "hosts" }],
    direction: "LR" } },
];
const sentence = { index: 0, text: "Here are the backup size, the VM counts, the change and the layout [S1].", uncited: false, heading: false,
  citations: [cite("S1", "hypervisor", "get_backup_subject", "backup sizes")] };
const answer = {
  answerId: "ans-1", conversationId: CID, turn: 1, actor: operator,
  asked: "2026-12-10T10:00:00.000Z",
  question: "Show me the backup size, the VM counts, what changed on vm-example-01 and how node-example-01 is laid out.",
  state: "answered",
  sources: { searched: ["hypervisor"], timedOut: [], failed: [] },
  sentences: [sentence],
  retracted: false, abstain: null, level3: "finished",
  finishedAt: "2026-12-10T10:00:08.000Z", cutOff: false,
  displays, toolCalls: [],
};
const summary = {
  conversationId: CID, actor: operator, started: answer.asked, lastTurnAt: answer.finishedAt,
  turnCount: 1, firstQuestion: answer.question, running: false,
};
const stream = [
  { type: "start", messageId: "ans-2", messageMetadata: { conversationId: CID, turn: 1 } },
  { type: "data-sentence", id: "s0", data: sentence },
  ...displays.map((d) => ({ type: "data-display", id: d.id, data: d })),
  { type: "finish", messageMetadata: { cutOff: false } },
].map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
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
const KINDS = ["chart", "stat", "diff", "diagram"];
try {
  for (const scheme of ["light", "dark"]) {
    // Ask at 1280 px: a stored conversation, so the blocks come from the reload path.
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1, colorScheme: scheme });
      const page = await context.newPage();
      await page.route("**/api/qa/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        const body = path.endsWith("/freshness") ? null
          : path === "/api/qa/conversations" ? { items: [summary], nextCursor: null }
          : { ...summary, turns: [answer] };
        return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { code: "not-found", message: "none" } });
      });
      await page.goto(`${origin}/ask/${encodeURIComponent(CID)}`);
      await page.locator("[data-slot=display-block][data-kind=diagram] .react-flow__node").first().waitFor();
      await page.waitForTimeout(500);
      for (const kind of KINDS) {
        const block = page.locator(`[data-slot=display-block][data-kind=${kind}]`);
        await block.scrollIntoViewIfNeeded();
        await block.screenshot({ path: join(outDir, `ask-${kind}-1280-${scheme}.png`) });
      }
      await context.close();
    }
    // The docked panel: ask through it so the blocks stream in; capture the panel at its width.
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 2600 }, deviceScaleFactor: 1, colorScheme: scheme });
      await context.addInitScript(() => localStorage.setItem("ip-assistant-mode", "docked"));
      const page = await context.newPage();
      await page.route("**/api/qa/**", (route) => {
        const req = route.request();
        const path = new URL(req.url()).pathname;
        if (req.method() === "POST" && path === "/api/qa/turns") {
          return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: stream });
        }
        return route.fulfill({ status: 404, json: { code: "not-found", message: "none" } });
      });
      await page.goto(`${origin}/design`);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(800);
      await page.keyboard.press("Control+j");
      const panel = page.getByRole("complementary", { name: "Assistant" });
      await panel.getByRole("textbox").fill(answer.question);
      await panel.getByRole("textbox").press("Control+Enter");
      await panel.locator("[data-slot=display-block][data-kind=diagram] .react-flow__node").first().waitFor();
      await page.waitForTimeout(500);
      console.log(scheme, "panel width", (await panel.boundingBox())?.width);
      for (const kind of KINDS) {
        const block = panel.locator(`[data-slot=display-block][data-kind=${kind}]`);
        await block.scrollIntoViewIfNeeded();
        await block.screenshot({ path: join(outDir, `panel-${kind}-${scheme}.png`) });
      }
      await panel.screenshot({ path: join(outDir, `panel-all-${scheme}.png`) });
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
