import { mcpUpstreamContract } from "@infra-plane/gateway/test/contract";
import { createFakeMcpUpstream, DEMO_URL, demoMcpServer } from "../src/index.js";

const SECRET = "demo-only-secret-value";

mcpUpstreamContract("mcp-upstream-fake", async () => {
  const fake = createFakeMcpUpstream({
    servers: {
      "demo.example.internal": demoMcpServer(),
      "slow.example.internal": { ...demoMcpServer(), delayMs: 400 },
      "guarded.example.internal": {
        ...demoMcpServer(),
        requireHeader: { name: "Authorization", value: `Bearer ${SECRET}` },
      },
    },
  });
  const target = { name: "demo", url: DEMO_URL, headers: {}, timeoutMs: 2000 };
  const at = (host: string, headers: Record<string, string> = {}, timeoutMs = 2000) => ({
    ...target,
    url: `http://${host}/mcp`,
    headers,
    timeoutMs,
  });
  return {
    port: fake,
    target,
    unreachable: at("missing.example.internal"),
    slow: at("slow.example.internal", {}, 100),
    guarded: {
      without: at("guarded.example.internal"),
      with: at("guarded.example.internal", { Authorization: `Bearer ${SECRET}` }),
      secret: SECRET,
    },
    async cleanup() {},
  };
});
