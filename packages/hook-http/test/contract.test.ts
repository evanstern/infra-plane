import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hookContract } from "@infra-plane/gateway/test/contract";
import { describe, expect, it } from "vitest";
import { createHttpHook, type HttpHookEntry } from "../src/index.js";

const SECRET = "hook-secret-value-777";

interface Seen {
  path: string;
  authorization: string | undefined;
  body: { stage: string; upstream: string; bundle?: string; message: { method: string } };
}

const startServer = async () => {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const body = JSON.parse(raw) as Seen["body"];
      seen.push({ path: req.url ?? "", authorization: req.headers.authorization, body });
      const json = (status: number, v: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(v));
      };
      switch (req.url) {
        case "/continue":
          return json(200, { action: "continue" });
        case "/empty":
          res.writeHead(204);
          return res.end();
        case "/refuse":
          return json(200, { action: "refuse", code: "policy", message: "Not allowed here." });
        case "/replace":
          return json(200, {
            action: "replace",
            message: { ...body.message, params: { name: "stats" } },
          });
        case "/garbage":
          res.writeHead(200);
          return res.end("not json");
        case "/slow":
          return void setTimeout(() => json(200, { action: "continue" }), 1500);
        default:
          return json(500, { error: "boom" });
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, seen, close: () => new Promise<void>((r) => server.close(() => r())) };
};

const entry = (url: string, over: Partial<HttpHookEntry> = {}): HttpHookEntry => ({
  id: "web",
  stage: "request",
  url,
  timeoutMs: 300,
  failMode: "refuse",
  ...over,
});

const ctx = {
  stage: "request" as const,
  upstream: "demo",
  message: {
    jsonrpc: "2.0" as const,
    id: 1,
    method: "tools/call",
    params: { name: "echo", arguments: { a: 1 } },
  },
};

hookContract("http", async () => {
  const s = await startServer();
  const make = (path: string, over: Partial<HttpHookEntry> = {}) =>
    createHttpHook(entry(`${s.url}${path}`, over));
  // One hook per case would be ideal; the contract takes one hook, so route by message content.
  const routed = {
    ...make("/continue"),
    async run(c: typeof ctx) {
      const name = (c.message.params as { arguments?: { route?: string } }).arguments?.route;
      return make(`/${name ?? "continue"}`).run(c);
    },
  };
  const at = (route: string) => ({
    ...ctx,
    message: { ...ctx.message, params: { name: "echo", arguments: { route } } },
  });
  return {
    hook: routed,
    cases: [
      { name: "continue", ctx: at("continue"), expect: "continue" },
      { name: "empty", ctx: at("empty"), expect: "continue" },
      { name: "refuse", ctx: at("refuse"), expect: "refuse" },
      { name: "replace", ctx: at("replace"), expect: "replace" },
      { name: "non-2xx under failMode refuse", ctx: at("status500"), expect: "refuse" },
      { name: "garbage", ctx: at("garbage"), expect: "refuse" },
      { name: "timeout", ctx: at("slow"), expect: "refuse" },
    ],
    cleanup: () => s.close(),
  };
});

describe("http hook", () => {
  it("posts stage, upstream, bundle and the message, with the header from its variable", async () => {
    const s = await startServer();
    const hook = createHttpHook(
      entry(`${s.url}/continue`, {
        headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_DEMO_HOOK_KEY" } }],
      }),
      { readEnv: (n) => (n === "IP_DEMO_HOOK_KEY" ? `Bearer ${SECRET}` : undefined) },
    );
    await hook.run({ ...ctx, bundle: "triage" });
    expect(s.seen[0]?.authorization).toBe(`Bearer ${SECRET}`);
    expect(s.seen[0]?.body).toMatchObject({
      stage: "request",
      upstream: "demo",
      bundle: "triage",
      message: { method: "tools/call" },
    });
    await s.close();
  });

  it("failMode continue lets a timeout or a non-2xx answer through; refuse stops it", async () => {
    const s = await startServer();
    for (const path of ["/status500", "/slow", "/garbage"]) {
      const open = createHttpHook(entry(`${s.url}${path}`, { failMode: "continue" }));
      expect((await open.run(ctx)).action, path).toBe("continue");
      const closed = createHttpHook(entry(`${s.url}${path}`, { failMode: "refuse" }));
      expect((await closed.run(ctx)).action, path).toBe("refuse");
    }
    await s.close();
  });

  it("an unreachable hook follows failMode and the refusal holds no URL or secret", async () => {
    const hook = createHttpHook(entry("http://127.0.0.1:1/x"));
    const r = await hook.run(ctx);
    expect(r.action).toBe("refuse");
    expect(JSON.stringify(r)).not.toContain("127.0.0.1");
  });

  it("a header variable that is not set follows failMode, without calling the hook", async () => {
    const s = await startServer();
    const hook = createHttpHook(
      entry(`${s.url}/continue`, {
        headers: [{ name: "Authorization", valueRef: { kind: "env", name: "IP_MISSING" } }],
      }),
      { readEnv: () => undefined },
    );
    expect((await hook.run(ctx)).action).toBe("refuse");
    expect(s.seen).toHaveLength(0);
    await s.close();
  });

  it("keeps its scope", () => {
    const hook = createHttpHook(
      entry("http://x.example.internal/h", { upstreams: ["demo"], bundles: ["b"] }),
    );
    expect(hook.upstreams).toEqual(["demo"]);
    expect(hook.bundles).toEqual(["b"]);
  });
});
