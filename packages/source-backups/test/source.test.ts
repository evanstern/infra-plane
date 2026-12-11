import { describe, expect, it } from "vitest";
import { createBackupsSource } from "../src/index.js";
import { makeState, NOW } from "./support.js";

const soon = () => new Date(Date.now() + 2000);
const src = createBackupsSource(
  { state: makeState },
  { uiBaseUrl: "https://ui.example.internal/", clock: () => NOW },
);

describe("source-backups", () => {
  it("declares live capabilities and the name backups", () => {
    expect(src.name).toBe("backups");
    expect(src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
  });

  it("puts the overview first for a backup word, then named subjects", async () => {
    const hits = await src.search("when was demo-db last restored and verified?", soon());
    expect(hits.map((h) => h.id)).toEqual(["backups", "backup/vm/9002"]);
  });

  it("matches a service by name and a VM by id, without the overview", async () => {
    expect((await src.search("tell me about media", soon())).map((h) => h.id)).toEqual([
      "backup/service/media",
    ]);
    expect((await src.search("what is 9001", soon())).map((h) => h.id)).toEqual(["backup/vm/9001"]);
  });

  it("returns no hits for a question about nothing backed up", async () => {
    expect(await src.search("what is the weather", soon())).toEqual([]);
  });

  it("fetches an overview with one whole line per subject and the unreachable source", async () => {
    const item = await src.fetch("backups", soon());
    expect(item?.kind).toBe("live");
    const rows = item?.content.split("\n").filter((l) => l.includes(" | flags "));
    expect(rows).toHaveLength(3);
    expect(item?.content).toContain("archive (archive): unreachable (mount gone)");
    expect(rows?.[0]).toContain("no-backup, unproven");
  });

  it("fetches a subject sheet with backups and proofs", async () => {
    const item = await src.fetch("backup/vm/9002", soon());
    expect(item?.content).toContain("Newest passed restore proof: passed");
    expect(item?.content).toContain("verification verified");
    const none = await src.fetch("backup/vm/9001", soon());
    expect(none?.content).toContain("Flags: no-backup, unproven");
    expect(none?.content).toContain("Newest backups:\nnone");
    expect((await src.fetch("backup/service/media", soon()))?.content).toContain("may be stale");
  });

  it("stamps read-time versions, locators and encoded links", async () => {
    const item = await src.fetch("backup/service/media", soon());
    expect(item?.ref).toEqual({
      locator: "live:backup/service/media",
      version: NOW.toISOString(),
      url: "https://ui.example.internal/backups/service%3Amedia",
    });
    expect((await src.fetch("backups", soon()))?.ref.url).toBe(
      "https://ui.example.internal/backups",
    );
  });

  it("returns null for an unknown or malformed id", async () => {
    expect(await src.fetch("backup/vm/1", soon())).toBeNull();
    expect(await src.fetch("nope", soon())).toBeNull();
  });

  it("reports gone and live currentVersion", async () => {
    const item = await src.fetch("backup/vm/9002", soon());
    if (!item) throw new Error("item");
    expect(await src.currentVersion(item.ref, soon())).toEqual({
      known: true,
      version: item.ref.version,
    });
    expect(await src.currentVersion({ ...item.ref, locator: "live:backup/vm/1" }, soon())).toEqual({
      known: false,
      reason: "gone",
    });
  });
});
