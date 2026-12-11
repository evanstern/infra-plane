// Captures the Ask screen with the steps line folded and expanded (spec 038, T013).
// Serves the built web bundle (pnpm --filter @infra-plane/web build) on a local port and answers
// the three /api/qa reads from the page with a stored conversation whose answer carries tool calls
// (the reload path, AnswerView.toolCalls). No server, store or model is involved; the page is the
// real Ask screen. Usage: node specs/038-chat-tool-loop/capture-screens.mjs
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
const step = (callId, operation, args, state, durationMs, summary, handle) => ({
  callId, operation, arguments: args, state, durationMs, summary, handle,
});
const answer = {
  answerId: "ans-1", conversationId: CID, turn: 1, actor: operator,
  asked: "2026-12-10T10:00:00.000Z",
  question: "Is vm-example-01 running, and did its last backup finish?",
  state: "answered",
  sources: { searched: ["hypervisor", "backups"], timedOut: [], failed: [] },
  sentences: [
    { index: 0, text: "vm-example-01 is running on node-example-01 [S1].", uncited: false, heading: false,
      citations: [cite("S1", "hypervisor", "get_vm vm-example-01", "vm-example-01 status running")] },
    { index: 1, text: "Its last backup finished at 02:00 and verified cleanly [S2].", uncited: false, heading: false,
      citations: [cite("S2", "backups", "get_backup_subject vm-example-01", "last backup ok")] },
  ],
  retracted: false, abstain: null, level3: "finished",
  finishedAt: "2026-12-10T10:00:08.000Z", cutOff: false,
  toolCalls: [
    step("call-1-1", "list_vms", { node: "node-example-01" }, "succeeded", 38, "4 VMs on node-example-01", null),
    step("call-1-2", "get_vm", { node: "node-example-01", vmid: 9001 }, "succeeded", 1250, "vm-example-01 is running", "S1"),
    step("call-2-1", "get_backup_subject", { subject: "vm-example-01" }, "succeeded", 212, "last backup ok, verified", "S2"),
    step("call-2-2", "get_task_log", { upid: "UPID:node-example-01:0000" }, "refused", 3, "Not allowed for this actor", null),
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
  for (const [vw, vh] of [[1280, 800], [390, 844]]) {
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
      const toggle = page.getByRole("button", { name: /4 tool calls/ });
      await toggle.waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(outDir, `ask-steps-folded-${vw}-${scheme}.png`) });
      await toggle.click();
      await page.getByText("get_task_log").waitFor();
      await page.waitForTimeout(150);
      await page.screenshot({ path: join(outDir, `ask-steps-expanded-${vw}-${scheme}.png`) });
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
