// Spec 082 T001: the unpack driver registry (D3): driver choice by file name, the list and unpack
// commands, how each tool's listing reads, and the entry refusals that run before anything is
// unpacked (SC-004). Also the base folder rules of the archive pool (D2).
import { describe, expect, it } from "vitest";
import {
  archiveBaseProblem,
  UNPACK_DRIVERS,
  unpackDriverFor,
  unsafeEntry,
} from "../src/app/drills/unpack.js";

describe("driver choice by file name", () => {
  it("knows the five formats, case-insensitively", () => {
    const pick = (f: string) => unpackDriverFor(f)?.id ?? null;
    expect(pick("photos-2026-12-01.tar")).toBe("tar");
    expect(pick("photos-2026-12-01.tar.gz")).toBe("tar.gz");
    expect(pick("photos-2026-12-01.TGZ")).toBe("tar.gz");
    expect(pick("photos-2026-12-01.tar.zst")).toBe("tar.zst");
    expect(pick("photos-2026-12-01.tar.xz")).toBe("tar.xz");
    expect(pick("photos-2026-12-01.zip")).toBe("zip");
  });

  it("refuses any other kind, so a plan can name the file", () => {
    for (const f of ["a.7z", "a.rar", "a.tar.bz2", "a.gz", "a", "a.tar.gz.sha256"]) {
      expect(unpackDriverFor(f)).toBeNull();
    }
  });

  it("every driver names the tools it needs on the drill host", () => {
    expect(UNPACK_DRIVERS.map((d) => d.id)).toEqual(["tar", "tar.gz", "tar.zst", "tar.xz", "zip"]);
    const need = (id: string) => UNPACK_DRIVERS.find((d) => d.id === id)?.tools;
    expect(need("tar")).toEqual(["tar"]);
    expect(need("tar.gz")).toEqual(["tar", "gzip"]);
    expect(need("tar.zst")).toEqual(["tar", "zstd"]);
    expect(need("tar.xz")).toEqual(["tar", "xz"]);
    expect(need("zip")).toEqual(["unzip"]);
  });
});

describe("the commands", () => {
  it("lists with the format's own tool and unpacks with options that keep the root closed", () => {
    const gz = unpackDriverFor("a.tar.gz");
    expect(gz?.listArgv("/b/drill-1/a.tar.gz")).toEqual([
      "tar",
      "--quoting-style=escape",
      "-tvzf",
      "/b/drill-1/a.tar.gz",
    ]);
    const un = gz?.unpackArgv("/b/drill-1/a.tar.gz", "/b/drill-1/root") ?? [];
    expect(un.slice(0, 3)).toEqual(["tar", "-xzf", "/b/drill-1/a.tar.gz"]);
    expect(un).toEqual(
      expect.arrayContaining(["-C", "/b/drill-1/root", "--no-same-owner", "--no-same-permissions"]),
    );
    expect(unpackDriverFor("a.tar.zst")?.unpackArgv("/x/a.tar.zst", "/x/root")).toContain("--zstd");
    expect(unpackDriverFor("a.tar.xz")?.unpackArgv("/x/a.tar.xz", "/x/root")[1]).toBe("-xJf");
    expect(unpackDriverFor("a.zip")?.listArgv("/x/a.zip")).toEqual(["unzip", "-Z", "/x/a.zip"]);
    expect(unpackDriverFor("a.zip")?.unpackArgv("/x/a.zip", "/x/root")).toEqual([
      "unzip",
      "-q",
      "-o",
      "/x/a.zip",
      "-d",
      "/x/root",
    ]);
  });
});

const TAR_LISTING = [
  "drwxr-xr-x app/app         0 2026-12-01 10:00 data/",
  "-rw-r--r-- app/app      1024 2026-12-01 10:00 data/with space.txt",
  "lrwxrwxrwx app/app         0 2026-12-01 10:00 data/latest -> with space.txt",
  "hrw-r--r-- app/app         0 2026-12-01 10:00 data/copy link to data/with space.txt",
].join("\n");

describe("how a listing reads", () => {
  it("parses tar -tv: names with spaces, symlink and hard link targets", () => {
    const entries = unpackDriverFor("a.tar")?.parseList(TAR_LISTING) ?? [];
    expect(entries).toEqual([
      { name: "data/", link: null, kind: "dir" },
      { name: "data/with space.txt", link: null, kind: "file" },
      { name: "data/latest", link: "with space.txt", kind: "symlink" },
      { name: "data/copy", link: "data/with space.txt", kind: "hardlink" },
    ]);
  });

  it("parses unzip -Z: files, directories and symlinks", () => {
    const text = [
      "Archive:  a.zip",
      "Zip file size: 1000 bytes, number of entries: 3",
      "drwxr-xr-x  3.0 unx        0 bx stor 26-Dec-01 10:00 data/",
      "-rw-r--r--  3.0 unx     1024 tx defN 26-Dec-01 10:00 data/a b.txt",
      "lrwxr-xr-x  3.0 unx       12 bx stor 26-Dec-01 10:00 data/latest",
      "3 files, 1036 bytes uncompressed, 800 bytes compressed:  22.8%",
    ].join("\n");
    expect(unpackDriverFor("a.zip")?.parseList(text)).toEqual([
      { name: "data/", link: null, kind: "dir" },
      { name: "data/a b.txt", link: null, kind: "file" },
      { name: "data/latest", link: "", kind: "symlink" },
    ]);
  });
});

describe("entry refusals (SC-004)", () => {
  const ok = { name: "data/a.txt", link: null, kind: "file" } as const;

  it("accepts plain relative entries and links that stay inside", () => {
    expect(unsafeEntry([ok, { name: "data/x", link: "a.txt", kind: "symlink" }])).toBeNull();
    expect(unsafeEntry([{ name: "./data/a.txt", link: null, kind: "file" }])).toBeNull();
  });

  it("refuses an absolute entry and names it", () => {
    expect(unsafeEntry([ok, { name: "/etc/passwd", link: null, kind: "file" }])).toEqual({
      entry: "/etc/passwd",
      why: "an absolute path",
    });
  });

  it("refuses a .. entry at any depth", () => {
    for (const name of ["../etc/passwd", "data/../../x", "data/.."]) {
      expect(unsafeEntry([{ name, link: null, kind: "file" }])?.why).toBe("a .. path part");
    }
  });

  it("refuses a link that points outside the root", () => {
    expect(unsafeEntry([{ name: "a", link: "/etc/shadow", kind: "symlink" }])?.why).toBe(
      "a link to an absolute path",
    );
    expect(unsafeEntry([{ name: "a", link: "../../x", kind: "hardlink" }])?.why).toBe(
      "a link with a .. path part",
    );
  });

  it("refuses control characters in a name", () => {
    expect(unsafeEntry([{ name: "a\u0001b", link: null, kind: "file" }])?.why).toBe(
      "control characters",
    );
  });

  it("refuses any zip symlink, since its target is not listed", () => {
    expect(unsafeEntry([{ name: "a", link: "", kind: "symlink" }], "zip")?.why).toBe(
      "a symbolic link (not allowed in a zip archive)",
    );
  });
});

describe("the base folder (D2)", () => {
  it("accepts an absolute folder of two or more parts", () => {
    expect(archiveBaseProblem("/var/tmp/infra-plane-drills")).toBeNull();
    expect(archiveBaseProblem("/srv/drills")).toBeNull();
  });

  it("refuses /, one part, a relative path and .. anywhere", () => {
    expect(archiveBaseProblem("/")).toMatch(/must not be \//);
    expect(archiveBaseProblem("/srv")).toMatch(/at least two/);
    expect(archiveBaseProblem("srv/drills")).toMatch(/absolute/);
    expect(archiveBaseProblem("/srv/../etc")).toMatch(/\.\./);
    expect(archiveBaseProblem("/srv//drills/")).toMatch(/clean/);
    expect(archiveBaseProblem("/srv/dri lls")).toMatch(/characters/);
  });
});
