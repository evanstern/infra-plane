// Captures the Ask screen with a table, an entity and a log block, and the steps line with one
// Raw result open (spec 039, T008). Adapted from specs/038-chat-tool-loop/capture-screens.mjs.
// Serves the built web bundle (pnpm --filter @infra-plane/web build) on a local port and answers
// the three /api/qa reads from the page with a stored conversation whose answer carries tool calls
// (the reload path, AnswerView.displays and toolCalls). No server, store or model is involved; the page is the
// real Ask screen. Usage: node specs/039-display-blocks-phase-1/capture-screens.mjs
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
const displays = [
  { ...frame("display-call-1", "S1", "VMs on node-example-01", "/"), kind: "table", payload: {
    columns: [
      { key: "vmid", label: "VM", type: "number" }, { key: "name", label: "Name", type: "text" },
      { key: "node", label: "Node", type: "text" }, { key: "status", label: "Status", type: "state" },
    ],
    rows: [
      { vmid: 9001, name: "vm-example-01", node: "node-example-01", status: "running" },
      { vmid: 9002, name: "vm-example-02", node: "node-example-01", status: "stopped" },
      { vmid: 9003, name: "vm-example-03", node: "node-example-01", status: "paused" },
      { vmid: 9004, name: "vm-example-04", node: "node-example-01", status: "running" },
    ] } },
  { ...frame("display-call-2", "S2", "vm-example-01", "/vms/9001"), kind: "entity", payload: {
    kind: "vm", name: "vm-example-01", placement: "node-example-01",
    pills: [{ label: "status", state: "running" }, { label: "lock", state: "unlocked" }],
    facts: [{ label: "VM id", value: 9001 }, { label: "CPU count", value: 4 }, { label: "Memory max", value: 8589934592 }, { label: "Uptime (s)", value: 86400 }] } },
  { ...frame("display-call-3", "S3", "Task log of plan-example-01", null), kind: "log", payload: { lines: [
    { at: "2026-12-10T09:58:01.000Z", text: "starting shutdown of vm-example-01" },
    { at: "2026-12-10T09:58:03.000Z", text: "guest agent answered" },
    { at: "2026-12-10T09:58:09.000Z", text: "task finished OK" },
  ] } },
];
const answer = {
  answerId: "ans-1", conversationId: CID, turn: 1, actor: operator,
  asked: "2026-12-10T10:00:00.000Z",
  question: "Show me the VMs on node-example-01, the first one in detail, and its last task log.",
  state: "answered",
  sources: { searched: ["hypervisor"], timedOut: [], failed: [] },
  sentences: [
    { index: 0, text: "node-example-01 hosts four VMs, and vm-example-01 is running [S1].", uncited: false, heading: false,
      citations: [cite("S1", "hypervisor", "list_vms node-example-01", "4 VMs on node-example-01")] },
  ],
  retracted: false, abstain: null, level3: "finished",
  finishedAt: "2026-12-10T10:00:08.000Z", cutOff: false,
  displays,
  toolCalls: [
    step("call-1", "list_vms", { node: "node-example-01" }, "succeeded", 38, "4 VMs on node-example-01", "S1",
      '{"vms":[{"vmid":9001,"name":"vm-example-01","status":"running"},{"vmid":9002,"name":"vm-example-02","status":"stopped"}]}'),
    step("call-2", "get_vm", { node: "node-example-01", vmid: 9001 }, "succeeded", 1250, "vm-example-01 is running", "S2"),
    step("call-3", "get_task_log", { planId: "plan-example-01" }, "succeeded", 21, "3 lines", "S3"),
  ],
};
const summary = {
  conversationId: CID, actor: operator, started: answer.asked, lastTurnAt: answer.finishedAt,
  turnCount: 1, firstQuestion: answer.question, running: false,
};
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
try {
  for (const [vw, vh] of [[1280, 1400], [390, 1900]]) {
    for (const scheme of ["light", "dark"]) {
      const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, colorScheme: scheme });
      const page = await context.newPage();
      await page.route("**/api/qa/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        const body = path.endsWith("/freshness") ? null
          : path === "/api/qa/conversations" ? { items: [summary], nextCursor: null }
          : { ...summary, turns: [answer] };
        return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, json: { code: "not-found", message: "none" } });
      });
      await page.goto(`${origin}/ask/${encodeURIComponent(CID)}`);
      const toggle = page.getByRole("button", { name: /3 tool calls/ });
      await toggle.waitFor();
      await page.getByRole("log").first().waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(outDir, `ask-displays-${vw}-${scheme}.png`) });
      await toggle.click();
      await page.getByRole("button", { name: "Raw result" }).first().click();
      await page.getByRole("button", { name: "Raw result" }).first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(outDir, `ask-steps-raw-result-${vw}-${scheme}.png`) });
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
