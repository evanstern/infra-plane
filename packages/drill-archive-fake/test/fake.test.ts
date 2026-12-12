// Spec 082 T001 (D4): the fake archive adapter's fixtures. Every failure path ends with no folder
// left, except the failed teardown, which leaves exactly one (SC-002).
import { isPortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeArchiveDrill, FAKE_ARCHIVE_FILES } from "../src/index.js";

const backup = (file: string) =>
  ({
    kind: "archive",
    id: `photos/${file}`,
    service: "photos",
    file,
    sizeBytes: 1000,
    sha256: "a".repeat(64),
  }) as const;
const later = () => new Date(Date.now() + 30_000);
const CHECKS = [
  { kind: "unpack" },
  { kind: "file", path: "/data/db.sqlite" },
  { kind: "command", argv: ["ls", "data"] },
] as const;

const drill = async (file: string) => {
  const port = createFakeArchiveDrill();
  const t = await port.prepare(backup(file), { planId: "plan-1" });
  await port.start(t);
  const results = await port.probe(t, CHECKS, later());
  return { port, t, results };
};

describe("fixtures", () => {
  it("a pass: every check passes and the folder is removed", async () => {
    const { port, t, results } = await drill(FAKE_ARCHIVE_FILES.passes);
    expect(t).toEqual({ id: "drill-plan-1", label: "scratch folder on vm:9001" });
    expect(results.map((r) => r.status)).toEqual(["passed", "passed", "passed"]);
    await port.teardown(t);
    expect(await port.listLeftovers()).toEqual([]);
  });

  it("a missing file fails that check only", async () => {
    const { results } = await drill(FAKE_ARCHIVE_FILES.missingFile);
    expect(results.map((r) => r.status)).toEqual(["passed", "failed", "passed"]);
    expect(results[1]?.detail).toContain("/data/db.sqlite");
  });

  it("an archive changed in transit fails the unpack check and runs nothing else", async () => {
    const { results } = await drill(FAKE_ARCHIVE_FILES.changedInTransit);
    expect(results.map((r) => r.status)).toEqual(["failed", "not-run", "not-run"]);
    expect(results[0]?.detail).toContain("archive changed in transit");
  });

  it("a refused entry names the entry", async () => {
    const { results } = await drill(FAKE_ARCHIVE_FILES.refusedEntry);
    expect(results[0]).toMatchObject({ status: "failed" });
    expect(results[0]?.detail).toContain("../etc/passwd");
    expect(results.slice(1).map((r) => r.status)).toEqual(["not-run", "not-run"]);
  });

  it("not enough space is a Conflict from prepare and leaves no folder", async () => {
    const port = createFakeArchiveDrill();
    const err = await port
      .prepare(backup(FAKE_ARCHIVE_FILES.noSpace), { planId: "plan-2" })
      .catch((e: unknown) => e);
    expect(isPortError(err, "Conflict")).toBe(true);
    expect((err as Error).message).toContain("not enough space on the drill host");
    expect(await port.listLeftovers()).toEqual([]);
  });

  it("a failed teardown leaves exactly one folder, listed with its host", async () => {
    const { port, t } = await drill(FAKE_ARCHIVE_FILES.teardownFails);
    await expect(port.teardown(t)).rejects.toThrow();
    expect(await port.listLeftovers()).toEqual([
      { id: "drill-plan-1", label: "scratch folder drill-plan-1 on vm:9001" },
    ]);
  });

  it("refuses a second drill of the same plan and any target outside the pool", async () => {
    const port = createFakeArchiveDrill();
    await port.prepare(backup(FAKE_ARCHIVE_FILES.passes), { planId: "plan-3" });
    const dup = await port
      .prepare(backup(FAKE_ARCHIVE_FILES.passes), { planId: "plan-3" })
      .catch((e: unknown) => e);
    expect(isPortError(dup, "Conflict")).toBe(true);
    const out = await port.teardown({ id: "/etc", label: "x" }).catch((e: unknown) => e);
    expect(isPortError(out, "Forbidden")).toBe(true);
  });

  it("states where it runs, for the plan preview", () => {
    expect(createFakeArchiveDrill().location()).toEqual({
      host: "vm:9001",
      base: "/var/tmp/infra-plane-drills",
    });
  });

  it("an unknown archive passes when a fallback is set, else is NotFound", async () => {
    const strict = createFakeArchiveDrill();
    const err = await strict
      .prepare(backup("wiki-2026-12-01.tar.zst"), { planId: "p" })
      .catch((e: unknown) => e);
    expect(isPortError(err, "NotFound")).toBe(true);
    const lax = createFakeArchiveDrill({ fallback: "passes" });
    await expect(
      lax.prepare(backup("wiki-2026-12-01.tar.zst"), { planId: "p" }),
    ).resolves.toBeTruthy();
  });
});
