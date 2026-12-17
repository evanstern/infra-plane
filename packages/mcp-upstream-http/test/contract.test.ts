import { mcpUpstreamContract } from "@infra-plane/gateway/test/contract";
import { createHttpMcpUpstream } from "../src/index.js";
import { SECRET, startMcpFixture } from "./fixtures/mcp-fixture-server.js";

mcpUpstreamContract("mcp-upstream-http", async () => {
  const fx = await startMcpFixture();
  const at = (path: string, headers: Record<string, string> = {}, timeoutMs = 2000) => ({
    name: "fixture",
    url: `${fx.url}${path}`,
    headers,
    timeoutMs,
  });
  return {
    port: createHttpMcpUpstream(),
    target: at("/json"),
    // A port nothing listens on.
    unreachable: { ...at("/json"), url: "http://127.0.0.1:1/json" },
    slow: at("/slow", {}, 100),
    guarded: {
      without: at("/guarded"),
      with: at("/guarded", { Authorization: `Bearer ${SECRET}` }),
      secret: SECRET,
    },
    cleanup: () => fx.close(),
  };
});
