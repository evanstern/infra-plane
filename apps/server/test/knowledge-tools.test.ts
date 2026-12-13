// Spec 120: the knowledge tools reach the Q&A sources through createApp's services (a service
// built there must also be passed through start-up, so this guards the wiring).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const TOOLS = ["knowledge_search", "knowledge_fetch"];

const mintKey = async (h: Harness): Promise<string> => {
  const r = await signIn(h, "operator@example.internal");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie ?? ""}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${r.cookie ?? ""}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "knowledge-tools" }),
  });
  return ((await res.json()) as { secret: string }).secret;
};

let rpcId = 0;
const rpc = async (h: Harness, secret: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

const names = async (h: Harness, secret: string): Promise<string[]> =>
  (((await rpc(h, secret, "tools/list", {})).result?.tools ?? []) as { name: string }[]).map(
    (t) => t.name,
  );

describe("knowledge tools", () => {
  let h: Harness;
  let secret = "";
  beforeAll(async () => {
    h = await startHarness({ configEnv: { IP_FAKE_SOURCE: "true", IP_LLM_KIND: "fake" } });
    secret = await mintKey(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("are offered to an agent key", async () => {
    expect(await names(h, secret)).toEqual(expect.arrayContaining(TOOLS));
  });

  it("search the configured sources and refuse an unknown one as not-found", async () => {
    const res = await rpc(h, secret, "tools/call", {
      name: "knowledge_search",
      arguments: { query: "backup restore" },
    });
    const sc = res.result?.structuredContent as {
      searched: string[];
      hits: { untrusted: boolean };
    };
    expect(sc.searched.length).toBeGreaterThan(0);
    expect(sc.hits.untrusted).toBe(true);
    const bad = await rpc(h, secret, "tools/call", {
      name: "knowledge_fetch",
      arguments: { source: "no-such-source", itemId: "x" },
    });
    expect(bad.result?.isError).toBe(true);
  });
});
