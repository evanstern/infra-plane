// Spec 178 D4 over HTTP: IP_GATEWAY_RATE_PER_CALLER makes the route answer 429 with Retry-After.
import { createFakeMcpUpstream } from "@infra-plane/mcp-upstream-fake";
import { beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let key = "";

beforeAll(async () => {
  h = await startHarness({
    configEnv: { IP_MCP_UPSTREAMS: "fake", IP_GATEWAY_RATE_PER_CALLER: "2" },
    mcpUpstreamFake: createFakeMcpUpstream(),
  });
  const cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const made = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "limit-agent", upstreams: ["demo"] }),
  });
  key = ((await made.json()) as { secret: string }).secret;
});

const call = (id: number) =>
  h.app.request("/mcp/gateway/demo", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "echo", arguments: { text: "hi" } },
    }),
  });

describe("default per-caller limit", () => {
  it("answers 429 with Retry-After once the bucket is empty, and the audit names the bucket", async () => {
    expect((await call(1)).status).toBe(200);
    expect((await call(2)).status).toBe(200);
    const r = await call(3);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    const body = (await r.json()) as { error: { data: { error: { code: string } } } };
    expect(body.error.data.error.code).toBe("gateway.rate_limited");
    const last = (await h.audits()).filter((e) => e.surface === "gateway").at(-1);
    expect(last).toMatchObject({ outcome: "refused", reason: "rate_limited" });
    expect(last?.target).toMatchObject({ limitBucket: "caller" });
  });
});
