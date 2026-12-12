// Unpack drivers (spec 082 D3, ADR-0047): how an archive of each format is listed and unpacked on a
// drill host. A driver is a table row: the file-name suffixes it reads, the tools it needs, the
// list command, the unpack command and how the listing reads. A new format is a new row. The
// adapter lists first, refuses any entry that could write outside the unpack root (`unsafeEntry`),
// and only then unpacks, with options that keep owners and permissions out of it.

/** One entry of an archive listing. */
export interface UnpackEntry {
  readonly name: string;
  /** The link target of a symbolic or hard link; "" when the listing does not show it; else null. */
  readonly link: string | null;
  readonly kind: "file" | "dir" | "symlink" | "hardlink" | "other";
}

export interface UnpackDriver {
  readonly id: "tar" | "tar.gz" | "tar.zst" | "tar.xz" | "zip";
  /** Lower-case file name endings this driver reads. */
  readonly suffixes: readonly string[];
  /** Programs the drill host needs; each is named when one is missing. */
  readonly tools: readonly string[];
  listArgv(archive: string): string[];
  unpackArgv(archive: string, root: string): string[];
  parseList(stdout: string): UnpackEntry[];
}

const TAR_LINE =
  /^([-dlhbcps])[rwxsStT-]{9}\s+\S+\s+\d+\s+\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)?\s(.*)$/;

const parseTar = (stdout: string): UnpackEntry[] => {
  const out: UnpackEntry[] = [];
  for (const line of stdout.split("\n")) {
    const m = TAR_LINE.exec(line.replace(/\r$/, ""));
    if (!m) continue;
    const type = m[1] as string;
    const rest = m[2] as string;
    if (type === "l") {
      const at = rest.lastIndexOf(" -> ");
      out.push(
        at < 0
          ? { name: rest, link: "", kind: "symlink" }
          : { name: rest.slice(0, at), link: rest.slice(at + 4), kind: "symlink" },
      );
    } else if (type === "h") {
      const at = rest.lastIndexOf(" link to ");
      out.push(
        at < 0
          ? { name: rest, link: "", kind: "hardlink" }
          : { name: rest.slice(0, at), link: rest.slice(at + 9), kind: "hardlink" },
      );
    } else {
      out.push({
        name: rest,
        link: null,
        kind: type === "d" ? "dir" : type === "-" ? "file" : "other",
      });
    }
  }
  return out;
};

const ZIP_LINE = /^([-dlbcps?])\S{6,9}\s+\S+\s+\S+\s+\d+\s+\S+\s+\S+\s+\S+\s+\d\d:\d\d\s(.+)$/;

const parseZip = (stdout: string): UnpackEntry[] => {
  const out: UnpackEntry[] = [];
  for (const line of stdout.split("\n")) {
    const m = ZIP_LINE.exec(line.replace(/\r$/, ""));
    if (!m) continue;
    const type = m[1] as string;
    const name = m[2] as string;
    out.push(
      type === "l"
        ? { name, link: "", kind: "symlink" }
        : { name, link: null, kind: type === "d" ? "dir" : type === "-" ? "file" : "other" },
    );
  }
  return out;
};

const KEEP_OUT = ["--no-same-owner", "--no-same-permissions"] as const;

const tarDriver = (
  id: UnpackDriver["id"],
  suffixes: readonly string[],
  tools: readonly string[],
  flag: string,
  extra: readonly string[],
): UnpackDriver => ({
  id,
  suffixes,
  tools,
  listArgv: (a) => ["tar", "--quoting-style=escape", `-tv${flag}f`, a],
  unpackArgv: (a, root) => ["tar", `-x${flag}f`, a, "-C", root, ...KEEP_OUT, ...extra],
  parseList: parseTar,
});

export const UNPACK_DRIVERS: readonly UnpackDriver[] = [
  tarDriver("tar", [".tar"], ["tar"], "", []),
  tarDriver("tar.gz", [".tar.gz", ".tgz"], ["tar", "gzip"], "z", []),
  {
    ...tarDriver("tar.zst", [".tar.zst"], ["tar", "zstd"], "", []),
    listArgv: (a) => ["tar", "--quoting-style=escape", "--zstd", "-tvf", a],
    unpackArgv: (a, root) => ["tar", "-xf", a, "-C", root, ...KEEP_OUT, "--zstd"],
  },
  tarDriver("tar.xz", [".tar.xz"], ["tar", "xz"], "J", []),
  {
    id: "zip",
    suffixes: [".zip"],
    tools: ["unzip"],
    listArgv: (a) => ["unzip", "-Z", a],
    unpackArgv: (a, root) => ["unzip", "-q", "-o", a, "-d", root],
    parseList: parseZip,
  },
];

/** The driver for a file name, or null for a format no driver reads. */
export const unpackDriverFor = (file: string): UnpackDriver | null => {
  const lower = file.toLowerCase();
  return UNPACK_DRIVERS.find((d) => d.suffixes.some((s) => lower.endsWith(s))) ?? null;
};

/** "tar and gzip": the tools of a driver, for a plan preview. */
export const describeUnpackTools = (d: UnpackDriver): string =>
  d.tools.length <= 1
    ? (d.tools[0] ?? "")
    : `${d.tools.slice(0, -1).join(", ")} and ${d.tools.at(-1)}`;

/** The suffixes every driver reads, for a refusal that names what is supported. */
export const SUPPORTED_ARCHIVE_SUFFIXES: readonly string[] = UNPACK_DRIVERS.flatMap(
  (d) => d.suffixes,
);

// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/;
const hasDotDot = (path: string): boolean => path.split("/").includes("..");

/**
 * The first entry that must not be unpacked, with the reason, or null. Refused: an absolute path, a
 * `..` part, control characters, a link to an absolute path or with a `..` part, and any zip
 * symbolic link (its target is not listed).
 */
export const unsafeEntry = (
  entries: readonly UnpackEntry[],
  driverId?: UnpackDriver["id"],
): { readonly entry: string; readonly why: string } | null => {
  for (const e of entries) {
    if (CONTROL.test(e.name)) return { entry: e.name, why: "control characters" };
    if (e.name.startsWith("/")) return { entry: e.name, why: "an absolute path" };
    if (hasDotDot(e.name)) return { entry: e.name, why: "a .. path part" };
    if (e.kind === "symlink" && driverId === "zip") {
      return { entry: e.name, why: "a symbolic link (not allowed in a zip archive)" };
    }
    if (e.link !== null && e.link !== "") {
      if (e.link.startsWith("/")) return { entry: e.name, why: "a link to an absolute path" };
      if (hasDotDot(e.link)) return { entry: e.name, why: "a link with a .. path part" };
    }
  }
  return null;
};

/** The rule an archive base folder breaks (spec 082 D2), or null. Shared by config and adapter. */
export const archiveBaseProblem = (base: string): string | null => {
  if (!base.startsWith("/")) return "must be an absolute path";
  if (base === "/") return "must not be /";
  if (!/^[A-Za-z0-9._+/-]+$/.test(base)) {
    return "must use only letters, digits and the characters . _ + - /";
  }
  if (hasDotDot(base)) return "must not contain ..";
  if (base.includes("//") || base.endsWith("/")) {
    return "must be a clean path (no empty parts, no trailing /)";
  }
  if (base.split("/").filter(Boolean).length < 2) return "must have at least two path parts";
  return null;
};

/** A name safe to put in a path on the drill host: the archive file, and the plan id in a folder. */
export const SAFE_PATH_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,200}$/;
