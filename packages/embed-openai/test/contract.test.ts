import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fakeVector } from "@infra-plane/gateway";
import { embedContract } from "@infra-plane/gateway/test/contract";
import { describe, expect, it } from "vitest";
import { createOpenAiEmbed, embeddingsUrl } from "../src/index.js";

interface Seen {
  path: string;
  authorization: string | undefined;
  body: { model: string; input: string[] };
}

/** An OpenAI-compatible server: returns `fakeVector` per input, out of order, to prove `index` is used. */
const startServer = async (mode: "ok" | "fail" | "short" = "ok") => {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      const body = JSON.parse(raw) as Seen["body"];
      seen.push({ path: req.url ?? "", authorization: req.headers.authorization, body });
      if (mode === "fail") {
        res.writeHead(500, { "content-type": "text/plain" });
        res.end(`boom ${body.input.join(" ")}`);
        return;
      }
      const data = body.input.map((t, index) => ({ index, embedding: fakeVector(t) }));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: mode === "short" ? data.slice(1) : [...data].reverse() }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    seen,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
};

embedContract("embed-openai", async () => {
  const ok = await startServer();
  const bad = await startServer("fail");
  return {
    port: createOpenAiEmbed({ url: ok.url, model: "demo-embed" }),
    failing: createOpenAiEmbed({ url: bad.url, model: "demo-embed" }),
    cleanup: async () => {
      await ok.close();
      await bad.close();
    },
  };
});

describe("embed-openai", () => {
  it("posts model and input to /v1/embeddings and maps vectors by index", async () => {
    const s = await startServer();
    const port = createOpenAiEmbed({ url: s.url, model: "demo-embed" });
    const v = await port.embed(["a ticket", "wiki page"]);
    expect(v).toEqual([fakeVector("a ticket"), fakeVector("wiki page")]);
    expect(s.seen[0]).toMatchObject({
      path: "/v1/embeddings",
      body: { model: "demo-embed", input: ["a ticket", "wiki page"] },
    });
    expect(s.seen[0]?.authorization).toBeUndefined();
    await s.close();
  });

  it("sends the key from the named variable, and never shows it in an error", async () => {
    const s = await startServer("fail");
    const env = { IP_DEMO_EMBED_KEY: "sk-secret-value-123" };
    const port = createOpenAiEmbed({
      url: s.url,
      model: "m",
      keyEnv: "IP_DEMO_EMBED_KEY",
      readEnv: (n) => env[n as keyof typeof env],
    });
    const err = await port.embed(["private query text"]).catch((e: Error) => e);
    expect(s.seen[0]?.authorization).toBe("Bearer sk-secret-value-123");
    expect((err as Error).message).not.toContain("sk-secret-value-123");
    expect((err as Error).message).not.toContain("private query text");
    await s.close();
  });

  it("refuses when the key variable is not set, naming the variable only", async () => {
    const port = createOpenAiEmbed({
      url: "http://127.0.0.1:1",
      model: "m",
      keyEnv: "IP_MISSING_KEY",
      readEnv: () => undefined,
    });
    await expect(port.embed(["x"])).rejects.toThrow("IP_MISSING_KEY");
  });

  it("refuses a reply with the wrong number of vectors", async () => {
    const s = await startServer("short");
    const port = createOpenAiEmbed({ url: s.url, model: "m" });
    await expect(port.embed(["a", "b"])).rejects.toThrow("one vector per text");
    await s.close();
  });

  it("accepts a base URL that already ends in /v1", () => {
    expect(embeddingsUrl("http://x.example.internal/v1/")).toBe(
      "http://x.example.internal/v1/embeddings",
    );
    expect(embeddingsUrl("http://x.example.internal")).toBe(
      "http://x.example.internal/v1/embeddings",
    );
  });
});
