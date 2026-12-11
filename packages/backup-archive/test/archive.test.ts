import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createArchiveBackupSource } from "../src/index.js";
import { put, removeRoot, sha, tempRoot } from "./support.js";

const soon = () => new Date(Date.now() + 10_000);
let root: string;
beforeEach(async () => {
  root = await tempRoot();
});
afterEach(() => removeRoot(root));

const find = async (source: ReturnType<typeof createArchiveBackupSource>, id: string) => {
  const found = (await source.listBackups(soon())).find((b) => b.id === id);
  if (!found) throw new Error(`${id} not listed`);
  return found;
};

describe("sidecar parsing", () => {
  it.each([
    ["garbage", "not a checksum\n"],
    ["short hash", "abc123  a.tar\n"],
    ["empty", ""],
    ["wrong filename", `${sha("x")}  other.tar\n`],
  ])("a %s sidecar leaves the archive unverified with a reason", async (_label, sidecar) => {
    await put(root, "db", "a.tar", "x", { sidecar });
    const b = await find(createArchiveBackupSource({ name: "a", root }), "db/a.tar");
    expect(b.verification.state).toBe("unverified");
    expect(b.verification.reason).toBeTruthy();
    expect(b.outcome).toBe("ok");
  });

  it("accepts an uppercase hash and a binary-mode marker", async () => {
    await put(root, "db", "a.tar", "x", { sidecar: `${sha("x").toUpperCase()} *a.tar\n` });
    const b = await find(createArchiveBackupSource({ name: "a", root }), "db/a.tar");
    expect(b.verification.state).toBe("verified");
  });
});

describe("hashing budget", () => {
  it("leaves archives pending once the budget is spent, then finishes on later passes", async () => {
    for (const n of ["a", "b", "c"]) await put(root, "db", `${n}.tar`, `${n}`.repeat(100));
    const source = createArchiveBackupSource({ name: "a", root, verifyBytesPerPass: 100 });
    const states = async () => (await source.listBackups(soon())).map((b) => b.verification.state);
    expect(await states()).toEqual(["verified", "pending", "pending"]);
    expect(await states()).toEqual(["verified", "verified", "pending"]);
    expect(await states()).toEqual(["verified", "verified", "verified"]);
  });

  it("verifies one archive larger than the whole budget in a single pass", async () => {
    await put(root, "db", "big.tar", "z".repeat(5000));
    const source = createArchiveBackupSource({ name: "a", root, verifyBytesPerPass: 10 });
    expect((await find(source, "db/big.tar")).verification.state).toBe("verified");
  });

  it("leaves everything pending when the deadline has passed", async () => {
    await put(root, "db", "a.tar", "x");
    const source = createArchiveBackupSource({ name: "a", root });
    const [b] = await source.listBackups(new Date(Date.now() - 1));
    expect(b?.verification.state).toBe("pending");
  });
});

describe("cache", () => {
  it("reuses a hash while path, size and mtime are unchanged, and rehashes on change", async () => {
    await put(root, "db", "a.tar", "one");
    const source = createArchiveBackupSource({ name: "a", root, verifyBytesPerPass: 1 });
    const first = await find(source, "db/a.tar");
    expect(first.verification.state).toBe("verified");
    // A budget of 1 byte would leave a new hash pending; a cache hit still verifies.
    const second = await find(source, "db/a.tar");
    expect(second.verification.state).toBe("verified");
    expect(second.verification.checkedAt).toEqual(first.verification.checkedAt);

    await put(root, "db", "a.tar", "changed bytes", {
      sidecar: `${sha("changed bytes")}  a.tar\n`,
    });
    const third = await find(source, "db/a.tar");
    expect(third.verification.state).toBe("verified");
    expect(third.sizeBytes).toBe(13);
  });

  it("checks the cached hash against a changed sidecar without rehashing", async () => {
    await put(root, "db", "a.tar", "one");
    const source = createArchiveBackupSource({ name: "a", root, verifyBytesPerPass: 1 });
    await find(source, "db/a.tar");
    await writeFile(join(root, "db", "a.tar.sha256"), `${sha("two")}  a.tar\n`);
    expect((await find(source, "db/a.tar")).verification.state).toBe("failed");
  });
});

describe("layout and errors", () => {
  it("skips sidecars, dot files and loose files, and names the subject after the folder", async () => {
    await put(root, "db", "a.tar", "x");
    await writeFile(join(root, "db", ".hidden"), "x");
    await writeFile(join(root, "loose.tar"), "x");
    await mkdir(join(root, ".trash"));
    const ids = (await createArchiveBackupSource({ name: "a", root }).listBackups(soon())).map(
      (b) => b.id,
    );
    expect(ids).toEqual(["db/a.tar"]);
  });

  it("reports a recent file as in progress and skips its hash", async () => {
    await put(root, "db", "a.tar", "x", { mtime: new Date() });
    const b = await find(createArchiveBackupSource({ name: "a", root }), "db/a.tar");
    expect(b.outcome).toBe("in-progress");
    expect(b.verification.state).toBe("pending");
  });

  it("throws Unreachable for a missing root", async () => {
    await expect(
      createArchiveBackupSource({ name: "a", root: join(root, "nope") }).listBackups(soon()),
    ).rejects.toMatchObject({ code: "Unreachable" });
  });

  it("throws Forbidden for a folder it cannot read", async () => {
    if (process.getuid?.() === 0) return;
    await put(root, "db", "a.tar", "x");
    await chmod(join(root, "db"), 0o000);
    try {
      await expect(
        createArchiveBackupSource({ name: "a", root }).listBackups(soon()),
      ).rejects.toMatchObject({
        code: "Forbidden",
      });
    } finally {
      await chmod(join(root, "db"), 0o755);
    }
  });
});
