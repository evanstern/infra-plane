import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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
