import { expect, it } from "vitest";
import { createExamplePlugin, startExamplePlugin } from "../src/index.js";

it("describes all four read ports", () => {
  const d = createExamplePlugin().describe();
  expect(d.protocol).toBe(1);
  expect(d.ports.map((p) => p.port)).toEqual(["checks", "logs", "metrics", "expiry"]);
});

it("serves a tool call over HTTP on a loopback port and demands its token", async () => {
  const running = await startExamplePlugin(0, { token: "example-only" });
  try {
    expect((await fetch(running.url, { method: "POST", body: "{}" })).status).toBe(401);
    const res = await fetch(running.url, {
      method: "POST",
      headers: {
        authorization: "Bearer example-only",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "metrics.hosts", arguments: {} },
      }),
    });
    const body = (await res.json()) as {
      result: { structuredContent: { hosts: { name: string }[] } };
    };
    expect(body.result.structuredContent.hosts.map((h) => h.name)).toEqual(["node-a", "node-b"]);
  } finally {
    await running.close();
  }
});
