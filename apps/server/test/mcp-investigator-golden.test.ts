// Spec 053 R5: the tools/list an investigator key sees, pinned like the default set's golden
// (mcp-tools.test.ts). The default golden is untouched; this one differs from it by exactly
// apply_change (removed) and find_runbook, get_document and report_hypothesis (added).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { qaFixture } from "./qa-support.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const GOLDEN = join(FIXTURES, "mcp-tools-list.investigator.golden.json");
const DEFAULT_GOLDEN = join(FIXTURES, "mcp-tools-list.golden.json");

let h: Harness;
let rpcId = 0;
let cookie = "";
let csrf = "";

const rpc = async (auth: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${auth}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

beforeAll(async () => {
  h = await startHarness({ qa: qaFixture().qa, agentRuntime: "fake" });
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(async () => {
  await h.close();
});

const mintInvestigator = async (): Promise<string> => {
  const res = await h.app.request("/api/agents/runtimes", {
    method: "POST",
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "golden-investigator", kind: "fake", role: "investigator" }),
  });
  return ((await res.json()) as { secret: string }).secret;
};

describe("tools/list golden for an investigator key", () => {
  it("matches the pinned names, titles, descriptions, schemas and annotations", async () => {
    const secret = await mintInvestigator();
    const tools = (await rpc(secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools).toHaveLength(28);
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
  });

  it("is the default set's golden without apply_change, plus the three investigation tools", async () => {
    const investigator = JSON.parse(readFileSync(GOLDEN, "utf8")) as { name: string }[];
    const base = JSON.parse(readFileSync(DEFAULT_GOLDEN, "utf8")) as { name: string }[];
    const names = (l: { name: string }[]) => l.map((t) => t.name);
    expect(names(investigator)).toEqual([
      ...names(base).filter((n) => n !== "apply_change"),
      "find_runbook",
      "get_document",
      "report_hypothesis",
    ]);
    // Every tool the two sets share is byte-identical in the two goldens.
    for (const t of investigator.filter((x) => names(base).includes(x.name))) {
      expect(t).toEqual(base.find((b) => b.name === t.name));
    }
  });
});
