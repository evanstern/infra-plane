// Demo helper: call one MCP tool on a running infra-plane with an agent key.
// Usage: pnpm demo:mcp --key <key> <tool> [<json arguments>]
// The URL is IP_URL (default http://localhost:8080) plus /mcp. This script never prints the key.
// pnpm echoes the command line, so to keep the key off the screen set IP_AGENT_KEY instead of --key.
import { parseArgs } from "node:util";

const usage = "usage: pnpm demo:mcp --key <key> <tool> [<json arguments>]";

const { values, positionals } = parseArgs({
  options: { key: { type: "string" }, url: { type: "string" } },
  allowPositionals: true,
});
const [tool, rawArgs = "{}"] = positionals;
const key = values.key ?? process.env.IP_AGENT_KEY;
if (!tool || !key) {
  console.error(usage);
  process.exit(2);
}

let args;
try {
  args = JSON.parse(rawArgs);
} catch {
  console.error(`the arguments are not valid JSON\n${usage}`);
  process.exit(2);
}

const base = (values.url ?? process.env.IP_URL ?? "http://localhost:8080").replace(/\/+$/, "");
const endpoint = base.endsWith("/mcp") ? base : `${base}/mcp`;

let res;
try {
  res = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: tool, arguments: args },
    }),
  });
} catch (err) {
  console.error(`cannot reach ${endpoint}: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}

const text = await res.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  console.error(`HTTP ${res.status}: ${text.slice(0, 500)}`);
  process.exit(1);
}

if (body.error) {
  // JSON-RPC errors are objects; the bearer check answers with an OAuth-style string.
  const e = body.error;
  const detail =
    typeof e === "string"
      ? [e, body.error_description].filter(Boolean).join(": ")
      : `${e.code}: ${e.message}`;
  console.error(`HTTP ${res.status}, error ${detail}`);
  process.exit(1);
}
if (!res.ok || !body.result) {
  console.error(`HTTP ${res.status}: ${JSON.stringify(body).slice(0, 500)}`);
  process.exit(1);
}

const { result } = body;
const toolText = result.content
  ?.map((c) => (c.type === "text" ? c.text : `[${c.type}]`))
  .join("\n");
// A tool error carries the registry code as structuredContent { error: { code, message } } (spec 025);
// print its readable text, which names the code, rather than the structured envelope.
const out = result.isError ? toolText : (result.structuredContent ?? toolText);
if (result.isError) {
  console.error(typeof out === "string" ? out : JSON.stringify(out, null, 2));
  process.exit(1);
}
console.log(typeof out === "string" ? out : JSON.stringify(out, null, 2));
