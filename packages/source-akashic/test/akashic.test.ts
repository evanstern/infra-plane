import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createAkashicSource } from "../src/index.js";
import { startReplay } from "./server.js";

const soon = () => new Date(Date.now() + 3000);
const ID = (n: number) => `11111111-0000-4000-8000-00000000000${n}`;

const make = async () => {
  const replay = await startReplay();
  const src = createAkashicSource({ transport: () => replay.transport() });
  return { replay, src };
};

describe("source-akashic", () => {
  it("declares as-indexed document capabilities", async () => {
    const { src, replay } = await make();
    expect(src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "as-indexed",
      kind: "document",
    });
    await replay.close();
  });

  it("ranks by list position and keeps snippets", async () => {
    const { src, replay } = await make();
    const hits = await src.search("backup", soon());
    expect(hits.map((h) => [h.id, h.rank])).toEqual([
      [ID(1), 1],
      [ID(2), 2],
      [ID(3), 3],
      [ID(4), 4],
    ]);
    expect(hits[1]?.snippet).toContain("Nightly");
    expect(replay.calls[0]).toMatchObject({ tool: "search_knowledge", args: { source: "all" } });
    expect(await src.search("nothing here", soon())).toEqual([]);
    await replay.close();
  });

  it("turns a passage hit into a page-locator citation that currentVersion resolves", async () => {
    const { src, replay } = await make();
    const [hit] = await src.search("passage", soon());
    expect(hit).toMatchObject({
      locator: `akashic:${ID(3)}#page=2`,
      page: 2,
      heading: "Retention",
    });
    const item = await src.fetch(hit?.id ?? "", soon());
    expect(item?.ref.locator).toBe(`akashic:${ID(3)}#page=2`);
    expect(item?.title).toBe("Backup convention (p. 2)");
    const cur = await src.currentVersion(item?.ref as never, soon());
    expect(cur).toEqual({ known: true, version: "2026-01-09T12:30:00Z" });
    expect(replay.calls.at(-1)).toMatchObject({ tool: "get_knowledge", args: { id: ID(3) } });
    await replay.close();
  });

  it("leaves entry hits without a locator and entry citations unchanged", async () => {
    const { src, replay } = await make();
    const hits = await src.search("backup", soon());
    expect(hits[2]).not.toHaveProperty("locator");
    expect(hits[2]?.id).toBe(ID(3));
    const item = await src.fetch(ID(3), soon());
    expect(item?.ref.locator).toBe(`akashic:${ID(3)}`);
    expect(item?.title).toBe("Backup convention");
    await replay.close();
  });

  it("fetches a code entry with line locator, commit version and a web link", async () => {
    const { src, replay } = await make();
    const item = await src.fetch(ID(1), soon());
    expect(item?.ref).toEqual({
      locator: "repo:sample-repo/src/backup.sh#L10-L38",
      version: "c0ffee0000000000000000000000000000000001",
      url: "https://git.example.internal/team/sample-repo/blob/c0ffee0000000000000000000000000000000001/src/backup.sh#L10-L38",
    });
    expect(item?.kind).toBe("document");
    expect(item?.content).toContain("tar czf");
    await replay.close();
  });

  it("fetches a document entry, with no line range", async () => {
    const { src, replay } = await make();
    const item = await src.fetch(ID(2), soon());
    expect(item?.ref.locator).toBe("repo:sample-repo/docs/backup.md");
    expect(item?.ref.url).toMatch(/\/blob\/c0ffee0+2\/docs\/backup\.md$/);
    await replay.close();
  });

  it("fetches a curated entry versioned by its update time, with no link", async () => {
    const { src, replay } = await make();
    const item = await src.fetch(ID(3), soon());
    expect(item?.ref).toEqual({
      locator: `akashic:${ID(3)}`,
      version: "2026-01-09T12:30:00Z",
      url: null,
    });
    expect(item?.updatedAt.toISOString()).toBe("2026-01-09T12:30:00.000Z");
    await replay.close();
  });

  it("gives no link when the repository URL is not a web URL", async () => {
    const { src, replay } = await make();
    const item = await src.fetch(ID(4), soon());
    expect(item?.ref.locator).toBe("repo:ssh-repo/notes/backup.md");
    expect(item?.ref.url).toBeNull();
    await replay.close();
  });

  it("currentVersion follows a re-index, and reports gone for a removed entry", async () => {
    const { src, replay } = await make();
    const item = await src.fetch(ID(2), soon());
    if (!item) throw new Error("expected item");
    expect(await src.currentVersion(item.ref, soon())).toEqual({
      known: true,
      version: item.ref.version,
    });
    replay.reindex(ID(2), { attributes: { last_commit_sha: "d00d" } });
    expect(await src.currentVersion(item.ref, soon())).toEqual({ known: true, version: "d00d" });
    const curated = await src.currentVersion(
      { locator: "akashic:99999999-0000-4000-8000-000000000999", version: "x", url: null },
      soon(),
    );
    expect(curated).toEqual({ known: false, reason: "gone" });
    await replay.close();
  });

  it("resolves an indexed ref from an earlier process by searching its path", async () => {
    const { src, replay } = await make();
    const cur = await src.currentVersion(
      { locator: "repo:sample-repo/docs/backup.md", version: "old", url: null },
      soon(),
    );
    expect(cur).toEqual({ known: true, version: "c0ffee0000000000000000000000000000000002" });
    await replay.close();
  });

  it("never throws from currentVersion when the server is slow", async () => {
    const { src, replay } = await make();
    replay.setSlow(true);
    const cur = await src.currentVersion(
      { locator: `akashic:${ID(3)}`, version: "x", url: null },
      new Date(Date.now() + 100),
    );
    expect(cur).toEqual({ known: false, reason: "unreachable" });
    await replay.close();
  });

  it("raises Unreachable when a call passes its deadline", async () => {
    const { src, replay } = await make();
    replay.setSlow(true);
    const started = Date.now();
    await expect(src.search("backup", new Date(started + 100))).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(Date.now() - started).toBeLessThan(500);
    await replay.close();
  });

  const withRepos = async (url: string) => {
    const replay = await startReplay();
    replay.setRepos({ repos: [{ name: "sample-repo", url }] });
    const src = createAkashicSource({ transport: () => replay.transport() });
    return { replay, src };
  };

  it("drops userinfo, query and fragment from the link base", async () => {
    const { src, replay } = await withRepos(
      "https://user:secret@git.example.internal:8443/team/sample-repo.git?x=1#y",
    );
    const item = await src.fetch(ID(1), soon());
    const url = item?.ref.url ?? "";
    expect(url.startsWith("https://git.example.internal:8443/team/sample-repo/blob/")).toBe(true);
    for (const bad of ["user", "secret", "@", "?x", "#y"]) expect(url).not.toContain(bad);
    await replay.close();
  });

  it("drops a username-only credential", async () => {
    const { src, replay } = await withRepos(
      "https://token@git.example.internal/team/sample-repo.git",
    );
    const item = await src.fetch(ID(2), soon());
    expect(item?.ref.url).toMatch(
      /^https:\/\/git\.example\.internal\/team\/sample-repo\/blob\/c0ffee0+2\/docs\/backup\.md$/,
    );
    await replay.close();
  });

  it("gives no link for an unparsable repository URL", async () => {
    const { src, replay } = await withRepos("https://");
    const item = await src.fetch(ID(1), soon());
    expect(item?.ref.url).toBeNull();
    await replay.close();
  });

  it("keeps the link of a plain repository URL", async () => {
    const { src, replay } = await withRepos("https://git.example.internal/team/sample-repo.git");
    const item = await src.fetch(ID(2), soon());
    expect(item?.ref.url).toBe(
      "https://git.example.internal/team/sample-repo/blob/c0ffee0000000000000000000000000000000002/docs/backup.md",
    );
    await replay.close();
  });

  it("returns the item without a link, well before the deadline, when list_repos stalls", async () => {
    const { src, replay } = await make();
    replay.setListRepos("stall");
    const started = Date.now();
    const item = await src.fetch(ID(1), new Date(started + 3000));
    const took = Date.now() - started;
    expect(item?.ref.url).toBeNull();
    expect(item?.content).toContain("tar czf");
    expect(took).toBeGreaterThanOrEqual(1500);
    expect(took).toBeLessThan(2800);
    await replay.close();
  }, 10_000);

  it("does not retry a failed list_repos within 30 s, and retries after", async () => {
    const replay = await startReplay();
    let offset = 0;
    const src = createAkashicSource({
      transport: () => replay.transport(),
      clock: () => Date.now() + offset,
    });
    replay.setListRepos("fail");
    const listCalls = () => replay.calls.filter((c) => c.tool === "list_repos").length;
    const first = await src.fetch(ID(1), soon());
    expect(first?.ref.url).toBeNull();
    expect(listCalls()).toBe(1);
    await src.fetch(ID(2), soon());
    expect(listCalls()).toBe(1);
    offset = 31_000;
    replay.setListRepos("ok");
    const later = await src.fetch(ID(2), new Date(Date.now() + offset + 3000));
    expect(listCalls()).toBe(2);
    expect(later?.ref.url).toContain("https://git.example.internal/team/sample-repo/blob/");
    await replay.close();
  });

  it("shares one list_repos call between concurrent fetches", async () => {
    const { src, replay } = await make();
    const items = await Promise.all([src.fetch(ID(1), soon()), src.fetch(ID(2), soon())]);
    expect(items.every((i) => i?.ref.url)).toBe(true);
    expect(replay.calls.filter((c) => c.tool === "list_repos")).toHaveLength(1);
    await replay.close();
  });

  it("bounds list_repos by a fetch deadline shorter than its own bound", async () => {
    const { src, replay } = await make();
    replay.setListRepos("stall");
    const started = Date.now();
    await src.fetch(ID(1), new Date(started + 1500)).catch(() => undefined);
    expect(Date.now() - started).toBeLessThan(1900);
    await replay.close();
  }, 10_000);

  it("sends the bearer token over HTTP and maps a failing endpoint to Unreachable", async () => {
    const seen: (string | undefined)[] = [];
    const server = createServer((req, res) => {
      seen.push(req.headers.authorization);
      res.writeHead(500).end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    const src = createAkashicSource({ url, token: "test-token" });
    await expect(src.search("backup", soon())).rejects.toMatchObject({ code: "Unreachable" });
    expect(seen[0]).toBe("Bearer test-token");
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  describe.each([401, 403])("a refused token (HTTP %i)", (status) => {
    const stub = async () => {
      const seen: string[] = [];
      const server = createServer((req, res) => {
        seen.push(`${req.method} ${req.headers.authorization ?? ""}`);
        res.writeHead(status, { "www-authenticate": 'Bearer realm="x"' }).end("denied");
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
      return {
        url,
        seen,
        close: async () => {
          server.closeAllConnections();
          await new Promise((r) => server.close(r));
        },
      };
    };

    it("maps to Forbidden on search, fetch and probe, once per connect, never a loop", async () => {
      const s = await stub();
      const src = createAkashicSource({ url: s.url, token: "bad-token" });
      const t0 = Date.now();
      await expect(src.search("backup", soon())).rejects.toMatchObject({
        code: "Forbidden",
        message: expect.stringContaining(String(status)),
      });
      await expect(src.fetch(ID(1), soon())).rejects.toMatchObject({ code: "Forbidden" });
      await expect(src.probe(soon())).rejects.toMatchObject({ code: "Forbidden" });
      expect(Date.now() - t0).toBeLessThan(2500);
      expect(s.seen.length).toBeLessThanOrEqual(9);
      expect(s.seen.every((l) => l.endsWith("Bearer bad-token") || l.startsWith("GET"))).toBe(true);
      await s.close();
    });
  });

  it("probe calls list_repos and resolves; a failing list_repos throws a PortError", async () => {
    const { src, replay } = await make();
    await src.probe(soon());
    expect(replay.calls.at(-1)).toMatchObject({ tool: "list_repos" });
    // The link-base failure cache must not hide a probe: a second probe calls again.
    await src.probe(soon());
    expect(replay.calls.filter((c) => c.tool === "list_repos")).toHaveLength(2);
    replay.setListRepos("fail");
    await expect(src.probe(soon())).rejects.toBeInstanceOf(PortError);
    await replay.close();
  });
});

// Opt-in real run: IP_TEST_AKASHIC_URL, optional IP_TEST_AKASHIC_TOKEN.
const realUrl = process.env.IP_TEST_AKASHIC_URL;
describe.skipIf(!realUrl)("source-akashic against a real Akashic", () => {
  it("searches and fetches the first hit", async () => {
    const src = createAkashicSource({
      url: realUrl ?? "",
      token: process.env.IP_TEST_AKASHIC_TOKEN,
    });
    const hits = await src.search(process.env.IP_TEST_AKASHIC_QUERY ?? "backup", soon());
    expect(hits.length).toBeGreaterThan(0);
    const item = await src.fetch((hits[0] as { id: string }).id, soon());
    expect(item?.ref.version).not.toBe("");
    expect(["boolean"]).toContain(
      typeof (await src.currentVersion(item?.ref as never, soon())).known,
    );
  });
});
