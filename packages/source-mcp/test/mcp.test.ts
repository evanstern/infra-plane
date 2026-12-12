import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { createFakeMcpServer, DEMO_NOTES } from "../src/fake.js";
import { createMcpSource } from "../src/index.js";
import { startScripted } from "./server.js";

const soon = () => new Date(Date.now() + 3000);
const json = (v: unknown) => JSON.stringify(v);

const makeFake = (over: Partial<Parameters<typeof createMcpSource>[0]> = {}) => {
  const fake = createFakeMcpServer();
  const src = createMcpSource({ name: "notes", transport: () => fake.transport(), ...over });
  return { fake, src };
};

describe("source-mcp over the fake notes server", () => {
  it("declares as-indexed document capabilities, personal when configured", async () => {
    const { src, fake } = makeFake({ personal: true });
    expect(src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "as-indexed",
      kind: "document",
      personal: true,
    });
    expect(makeFake().src.capabilities().personal).toBeUndefined();
    await fake.close();
  });

  it("searches, ranks by position and falls back to the id for a missing title", async () => {
    const { src, fake } = makeFake();
    const hits = await src.search("when is the demo-db maintenance window", soon());
    expect(hits.map((h) => [h.id, h.rank, h.title])).toEqual([
      ["note-window", 1, "demo-db maintenance window"],
    ]);
    expect(await src.search("coffee machine", soon())).toEqual([]);
    await fake.close();
  });

  it("fetches an item with the server's update time as its version", async () => {
    const { src, fake } = makeFake();
    const item = await src.fetch("note-spare", soon());
    expect(item?.ref).toEqual({
      locator: "mcp:notes/note-spare",
      version: "2026-05-20T12:00:00.000Z",
      url: "https://notes.example.internal/note-spare",
    });
    expect(item?.updatedAt.toISOString()).toBe("2026-05-20T12:00:00.000Z");
    expect(item?.kind).toBe("document");
    expect(item?.content).toContain("spare disk");
    await fake.close();
  });

  it("currentVersion follows an edit, and a missing document is gone", async () => {
    const { src, fake } = makeFake();
    const item = await src.fetch("note-spare", soon());
    const ref = item?.ref as NonNullable<typeof item>["ref"];
    expect(await src.currentVersion(ref, soon())).toEqual({
      known: true,
      version: ref.version,
    });
    fake.edit("note-spare", "changed", "2026-06-01T00:00:00.000Z");
    expect(await src.currentVersion(ref, soon())).toEqual({
      known: true,
      version: "2026-06-01T00:00:00.000Z",
    });
    expect(await src.fetch("nope", soon())).toBeNull();
    expect(
      await src.currentVersion({ locator: "mcp:notes/nope", version: "x", url: null }, soon()),
    ).toEqual({ known: false, reason: "gone" });
    expect(
      await src.currentVersion({ locator: "other:x", version: "x", url: null }, soon()),
    ).toEqual({ known: false, reason: "unreachable" });
    await fake.close();
  });

  it("caps results", async () => {
    const { src, fake } = makeFake({ maxResults: 1 });
    const hits = await src.search("maintenance spare disk slow", soon());
    expect(hits).toHaveLength(1);
    await fake.close();
  });

  it("serves every demo note", async () => {
    const { src, fake } = makeFake();
    for (const n of DEMO_NOTES) expect((await src.fetch(n.id, soon()))?.title).toBe(n.title);
    await fake.close();
  });
});

describe("source-mcp over scripted replies", () => {
  const make = (over: Partial<Parameters<typeof createMcpSource>[0]> = {}) => {
    const s = startScripted();
    const src = createMcpSource({ name: "docs2", transport: () => s.transport(), ...over });
    return { s, src };
  };

  it("tolerates extra fields in both replies", async () => {
    const { s, src } = make();
    s.reply.search = {
      text: json({
        results: [{ id: "a", title: "A", url: "https://x.example.internal/a", score: 1 }],
        next: "c",
      }),
    };
    s.reply.fetch = {
      text: json({
        id: "a",
        title: "A",
        text: "body",
        url: null,
        metadata: { tags: ["t"] },
        extra: 1,
      }),
    };
    expect((await src.search("q", soon()))[0]?.id).toBe("a");
    expect((await src.fetch("a", soon()))?.content).toBe("body");
    await s.close();
  });

  it("versions by a hash of the text when there is no updated_at", async () => {
    const { s, src } = make();
    s.reply.fetch = { text: json({ id: "a", title: "A", text: "hello", metadata: {} }) };
    const item = await src.fetch("a", soon());
    expect(item?.ref.version).toBe(`sha256:${createHash("sha256").update("hello").digest("hex")}`);
    expect(item?.ref.url).toBeNull();
    await s.close();
  });

  it("cuts long text, but versions the whole text", async () => {
    const { s, src } = make({ maxTextChars: 10 });
    const text = "x".repeat(50);
    s.reply.fetch = { text: json({ id: "a", title: "A", text }) };
    const item = await src.fetch("a", soon());
    expect(item?.content).toHaveLength(10);
    expect(item?.ref.version).toBe(`sha256:${createHash("sha256").update(text).digest("hex")}`);
    await s.close();
  });

  it("treats a tool error, bad JSON and a wrong shape as source failures", async () => {
    const { s, src } = make();
    s.reply.search = { text: "boom", isError: true };
    await expect(src.search("q", soon())).rejects.toMatchObject({ code: "Invalid" });
    expect(src.status().lastSearch?.ok).toBe(false);
    s.reply.search = { text: "not json" };
    await expect(src.search("q", soon())).rejects.toMatchObject({ code: "Invalid" });
    s.reply.search = { text: json({ hits: [] }) };
    await expect(src.search("q", soon())).rejects.toMatchObject({ code: "Invalid" });
    s.reply.fetch = { text: "server exploded", isError: true };
    await expect(src.fetch("a", soon())).rejects.toMatchObject({ code: "Invalid" });
    s.reply.fetch = { text: json({ id: "a", title: "A" }) };
    await expect(src.fetch("a", soon())).rejects.toMatchObject({ code: "Invalid" });
    s.reply.search = { text: json({ results: [] }) };
    await src.search("q", soon());
    expect(src.status().lastSearch?.ok).toBe(true);
    await s.close();
  });

  it("tells a missed deadline from other failures in its status", async () => {
    const { src, fake } = makeFake();
    expect(src.status().lastSearch).toBeNull();
    fake.setSlow(true);
    await expect(src.search("spare disk", new Date(Date.now() + 150))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(src.status().lastSearch).toMatchObject({ ok: false, timedOut: true });
    fake.setSlow(false);
    await src.search("spare disk", soon());
    expect(src.status().lastSearch).toMatchObject({ ok: true, timedOut: false });
    await fake.close();
  });

  it("maps a not-found tool error on fetch to a miss", async () => {
    const { s, src } = make();
    s.reply.fetch = { text: "document not found", isError: true };
    expect(await src.fetch("a", soon())).toBeNull();
    await s.close();
  });

  it("bounds a call by its own timeout when that is sooner than the deadline", async () => {
    const { s, src } = make({ timeoutMs: 150 });
    s.reply.search = "stall";
    const t0 = Date.now();
    await expect(src.search("q", new Date(Date.now() + 5000))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(Date.now() - t0).toBeLessThan(2000);
    await s.close();
  }, 10_000);

  it("answers unreachable when a call passes its deadline", async () => {
    const { s, src } = make();
    s.reply.search = "stall";
    await expect(src.search("q", new Date(Date.now() + 150))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(
      await src.currentVersion(
        { locator: "mcp:docs2/a", version: "v", url: null },
        new Date(Date.now() - 1),
      ),
    ).toEqual({ known: false, reason: "unreachable" });
    await s.close();
  }, 10_000);
});

describe("source-mcp over HTTP", () => {
  it("sends the bearer token and maps a failing endpoint to Unreachable", async () => {
    const seen: (string | undefined)[] = [];
    const server = createServer((req, res) => {
      seen.push(req.headers.authorization);
      res.writeHead(500).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    const src = createMcpSource({ name: "notes", url, token: "test-token" });
    await expect(src.search("q", soon())).rejects.toMatchObject({ code: "Unreachable" });
    expect(seen[0]).toBe("Bearer test-token");
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  it("maps a refused token to Forbidden without echoing it", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(401, { "www-authenticate": 'Bearer realm="x"' }).end("denied");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    const src = createMcpSource({ name: "notes", url, token: "secret-token-value" });
    const err = await src.search("q", soon()).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(err).toMatchObject({ code: "Forbidden" });
    expect(String(err?.message)).not.toContain("secret-token-value");
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
});
