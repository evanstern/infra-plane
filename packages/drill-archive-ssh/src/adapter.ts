// The SSH archive drill adapter (spec 082, ADR-0047). A drill is a scratch folder on a drill host:
// `<base>/drill-<planId>` with a marker file. The adapter streams an archive from the app's archive
// folder to it over SSH as the drill account, checks its SHA-256 on arrival against the sidecar,
// lists it, refuses any entry that could write outside the root, unpacks it with the format's own
// tool, and runs file and command checks inside `<folder>/root`. It never starts anything. Every
// remove is one guarded command: the folder must be directly under the base and hold the marker.
// Failures are PortError words only; a credential never enters a command line, a log or an error.
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import {
  archiveBaseProblem,
  type DrillArchiveBackup,
  type DrillArchiveLocation,
  type DrillArchivePort,
  type DrillArchiveStore,
  type DrillBackup,
  type DrillCapabilities,
  type DrillCheck,
  type DrillCheckResult,
  type DrillExecFn,
  type DrillPrepareOptions,
  type DrillTarget,
  drillMarkerDescription,
  isHostFactsError,
  PortError,
  redactSecrets,
  runExecCheck,
  SAFE_PATH_NAME,
  type UnpackDriver,
  unpackDriverFor,
  unsafeEntry,
} from "@infra-plane/core";
import {
  checkHostKey,
  type ExecRequest,
  type ExecResult,
  type KeySource,
  KeyUnavailable,
  loadKnownHosts,
  resolvePrivateKey,
  type SshExec,
  ssh2Exec,
  type TargetProvider,
} from "@infra-plane/host-ssh";

/** The drill account on one host: the host access record's `drill` account, resolved by the caller. */
export interface ArchiveDrillHostConfig {
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  /** The drill account's login name. */
  readonly user: string;
  readonly privateKey: KeySource;
  readonly knownHostsPath?: string | undefined;
  readonly knownHosts?: readonly string[] | undefined;
}

export interface ArchiveSshDrillOptions {
  /** The drill host entity (`IP_DRILL_ARCHIVE_HOST`). */
  readonly host: string;
  /** The base folder on it (`IP_DRILL_ARCHIVE_BASE`). Refused when `archiveBaseProblem` says so. */
  readonly base: string;
  /** The hosts with a drill account, read at each call so a change in the app applies at once. */
  readonly hosts: TargetProvider<ArchiveDrillHostConfig>;
  readonly archives: DrillArchiveStore;
  /** The SSH transport. Default: the ssh2 client. Tests inject a simulated host. */
  readonly exec?: SshExec;
  readonly readFile?: (path: string) => string;
  readonly clock?: () => Date;
}

const CAPABILITIES: DrillCapabilities = {
  sources: ["archive"],
  checks: ["unpack", "file", "command"],
  exec: true,
};

const MARKER = ".infra-plane-drill";
/** A drill folder's name: `drill-` and the plan id. Anything else is outside the pool. */
const FOLDER = /^drill-[A-Za-z0-9][A-Za-z0-9._+-]{0,200}$/;

const q = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;
/** A driver's argv as a command line: the program and its flags as they are, every path quoted. */
const words = (argv: readonly string[]): string =>
  argv
    .map((a, i) =>
      (i === 0 ? /^[a-z0-9]+$/ : /^-{1,2}[A-Za-z0-9][A-Za-z0-9=._-]*$/).test(a) ? a : q(a),
    )
    .join(" ");
const line = (s: string): string => redactSecrets(s.split("\n")[0]?.trim() ?? "").slice(0, 160);

const SHORT_MS = 60_000;
const MIN_COPY_MS = 10 * 60_000;
const MIN_UNPACK_MS = 30 * 60_000;

interface Prepared {
  /** Null when the archive arrived and unpacked; else why it did not. */
  readonly failure: string | null;
  readonly detail: string;
}

export const createArchiveSshDrillTarget = (opts: ArchiveSshDrillOptions): DrillArchivePort => {
  const problem = archiveBaseProblem(opts.base);
  if (problem !== null) {
    throw new Error(
      `IP_DRILL_ARCHIVE_BASE: ${problem}; see docs/restore-drills.md, "Archive drills"`,
    );
  }
  const base = opts.base;
  const host = opts.host;
  const clock = opts.clock ?? (() => new Date());
  const rawExec = opts.exec ?? ssh2Exec;
  const readFile = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const location: DrillArchiveLocation = { host, base };
  const prepared = new Map<string, Prepared>();
  const roots = new Map<string, string>();

  const folderOf = (id: string): string => `${base}/${id}`;

  const targetConfig = async (): Promise<ArchiveDrillHostConfig> => {
    const list =
      typeof opts.hosts === "function"
        ? await opts.hosts()
        : (opts.hosts as readonly ArchiveDrillHostConfig[]);
    const t = list.find((x) => x.entity === host);
    if (!t) {
      throw new PortError(
        "Forbidden",
        `host ${host} has no drill account in host access; see docs/restore-drills.md, "Archive drills"`,
      );
    }
    return t;
  };

  /** Runs one command on the drill host. A transport failure is a PortError, never a client string. */
  const sh = async (
    command: string,
    o: { stdin?: string | AsyncIterable<Uint8Array>; ms?: number } = {},
  ): Promise<ExecResult> => {
    const t = await targetConfig();
    let known: ReturnType<typeof loadKnownHosts>;
    try {
      known = loadKnownHosts(t, readFile);
    } catch {
      throw new PortError("Forbidden", `the known-hosts entries of ${host} cannot be read`);
    }
    let privateKey: string;
    try {
      privateKey = await resolvePrivateKey(t.privateKey);
    } catch (err) {
      throw new PortError(
        "Forbidden",
        err instanceof KeyUnavailable
          ? err.message
          : "the drill account's credential cannot be read",
      );
    }
    const req: ExecRequest = {
      address: t.address,
      port: t.port,
      user: t.user,
      privateKey,
      command,
      stdin: o.stdin ?? null,
      deadline: new Date(clock().getTime() + (o.ms ?? SHORT_MS)),
      checkHostKey: (key) => checkHostKey(known, t.address, t.port, key),
    };
    try {
      return await rawExec(req);
    } catch (err) {
      if (isHostFactsError(err)) {
        const forbidden = err.word === "unauthorized" || err.word === "host-key-mismatch";
        throw new PortError(
          forbidden ? "Forbidden" : "Unreachable",
          `the drill host ${host}: ${err.word}`,
        );
      }
      throw new PortError("Unreachable", `the drill host ${host} could not be reached`);
    }
  };

  const inPool = (target: DrillTarget): string => {
    if (!FOLDER.test(target.id)) {
      throw new PortError("Forbidden", `target ${target.id} is outside the drill base folder`);
    }
    return folderOf(target.id);
  };

  /** The one remove: directly under the base, marker present, else nothing is touched. */
  const guardedRemove = async (id: string): Promise<"removed" | "gone"> => {
    const f = folderOf(id);
    const m = `${f}/${MARKER}`;
    const r = await sh(
      `if [ ! -e ${q(f)} ]; then echo gone; elif [ -f ${q(m)} ]; then rm -rf -- ${q(f)} && echo removed; else echo unmarked; fi`,
    );
    const word = r.stdout.trim();
    if (r.code === 0 && (word === "removed" || word === "gone")) return word;
    if (word === "unmarked") {
      throw new PortError("Forbidden", `target ${id} does not carry the drill marker`);
    }
    throw new PortError("Unreachable", `removing ${id} failed`);
  };

  const avail = (df: string): number | null => {
    const cols = (df.trim().split("\n")[1] ?? "").trim().split(/\s+/);
    const kib = Number(cols[3]);
    return Number.isFinite(kib) ? kib * 1024 : null;
  };

  const prepare = async (backup: DrillBackup, o: DrillPrepareOptions): Promise<DrillTarget> => {
    if (backup.kind !== "archive") {
      throw new PortError("Invalid", `cannot restore a ${String(backup.kind)} backup`);
    }
    const b: DrillArchiveBackup = backup;
    const driver = SAFE_PATH_NAME.test(b.file) ? unpackDriverFor(b.file) : null;
    if (!driver) {
      throw new PortError(
        "Invalid",
        `no unpack driver reads the archive file name ${JSON.stringify(b.file.slice(0, 80))}`,
      );
    }
    // A plan id is a urn: the folder is named for its trailing uuid.
    const stem = o.planId.slice(o.planId.lastIndexOf(":") + 1);
    if (!SAFE_PATH_NAME.test(stem)) {
      throw new PortError("Invalid", "the plan id is not a safe folder name");
    }
    if (!/^[0-9a-f]{64}$/.test(b.sha256) || !Number.isFinite(b.sizeBytes) || b.sizeBytes < 0) {
      throw new PortError("Invalid", "the archive's size or checksum is missing");
    }
    const id = `drill-${stem}`;
    if (prepared.has(id)) {
      throw new PortError("Conflict", "a drill folder for this plan already exists");
    }
    await targetConfig();

    const df = await sh(`df -Pk -- ${q(base)}`);
    const free = df.code === 0 ? avail(df.stdout) : null;
    if (free === null) {
      throw new PortError(
        "Unreachable",
        `the free space of ${base} on the drill host cannot be read`,
      );
    }
    if (free < 2 * b.sizeBytes) {
      throw new PortError("Conflict", "not enough space on the drill host");
    }

    const f = folderOf(id);
    const root = `${f}/root`;
    const archivePath = `${f}/${b.file}`;
    const made = await sh(
      `mkdir -- ${q(f)} && printf '%s\\n' ${q(drillMarkerDescription(o.planId))} > ${q(`${f}/${MARKER}`)} && mkdir -- ${q(root)}`,
    );
    if (made.code !== 0) {
      if (/exists/i.test(made.stderr)) {
        throw new PortError("Conflict", "a drill folder for this plan already exists");
      }
      throw new PortError("Unreachable", `the drill folder cannot be made: ${line(made.stderr)}`);
    }
    const result = (failure: string | null, detail: string): DrillTarget => {
      prepared.set(id, { failure, detail });
      return { id, label: `scratch folder on ${host}` };
    };
    try {
      const copy = await sh(`cat > ${q(archivePath)}`, {
        stdin: opts.archives.open(b.service, b.file),
        ms: Math.max(MIN_COPY_MS, (b.sizeBytes / (1024 * 1024)) * 1000),
      });
      if (copy.code !== 0) {
        throw new PortError(
          "Unreachable",
          `copying the archive to the drill host failed: ${line(copy.stderr)}`,
        );
      }
      const hash = await sh(`sha256sum -- ${q(archivePath)}`, { ms: MIN_COPY_MS });
      if (hash.code === 127) {
        return result("sha256sum not found on the drill host", "");
      }
      const got = (hash.stdout.trim().split(/\s+/)[0] ?? "").toLowerCase();
      if (hash.code !== 0 || got !== b.sha256) {
        return result(
          "archive changed in transit: its checksum on the drill host differs from the sidecar",
          "",
        );
      }
      return await unpack(driver, archivePath, root, result);
    } catch (err) {
      // Nothing is left behind by a failed prepare unless the remove itself fails (a leftover).
      await guardedRemove(id).catch(() => undefined);
      throw err;
    }
  };

  const unpack = async (
    driver: UnpackDriver,
    archivePath: string,
    root: string,
    result: (failure: string | null, detail: string) => DrillTarget,
  ): Promise<DrillTarget> => {
    const run = (argv: readonly string[], ms: number): Promise<ExecResult> =>
      sh(words(argv), { ms });
    const missing = (argv: readonly string[], r: ExecResult): string | null =>
      r.code === 127 ? `${argv[0]} not found on the drill host` : null;

    const listArgv = driver.listArgv(archivePath);
    const listed = await run(listArgv, MIN_UNPACK_MS);
    const gone = missing(listArgv, listed);
    if (gone) return result(gone, "");
    if (listed.code !== 0) {
      return result(
        `the archive cannot be listed (exit ${listed.code}): ${line(listed.stderr)}`,
        "",
      );
    }
    const entries = driver.parseList(listed.stdout);
    if (driver.id !== "zip") {
      const lines = listed.stdout.split("\n").filter((l) => l.trim() !== "").length;
      if (entries.length !== lines) {
        return result("the archive listing could not be read, so nothing was unpacked", "");
      }
    }
    const bad = unsafeEntry(entries, driver.id);
    if (bad) {
      return result(
        `refused entry ${redactSecrets(bad.entry).slice(0, 200)}: ${bad.why}; nothing was unpacked`,
        "",
      );
    }
    const unpackArgv = driver.unpackArgv(archivePath, root);
    const done = await run(unpackArgv, MIN_UNPACK_MS);
    const noTool = missing(unpackArgv, done);
    if (noTool) return result(noTool, "");
    if (done.code !== 0) {
      return result(`unpacking failed (exit ${done.code}): ${line(done.stderr)}`, "");
    }
    return result(null, `unpacked ${entries.length} entries with ${driver.tools.join(" and ")}`);
  };

  const requireMarker = async (id: string): Promise<void> => {
    const r = await sh(`test -f ${q(`${folderOf(id)}/${MARKER}`)}`);
    if (r.code !== 0) {
      throw new PortError("Forbidden", `target ${id} does not carry the drill marker`);
    }
  };

  const probe = async (
    target: DrillTarget,
    checks: readonly DrillCheck[],
    deadline: Date,
    secrets: Readonly<Record<string, string>> = {},
  ): Promise<DrillCheckResult[]> => {
    const f = inPool(target);
    const state = prepared.get(target.id);
    if (!state) throw new PortError("NotFound", "the drill folder is not known to this process");
    const root = `${f}/root`;
    const results: DrillCheckResult[] = [];

    const realRoot = async (): Promise<string> => {
      const cached = roots.get(target.id);
      if (cached) return cached;
      const r = await sh(`realpath -- ${q(root)}`);
      if (r.code !== 0 || r.stdout.trim() === "") {
        throw new PortError("Unreachable", "the unpack root cannot be resolved on the drill host");
      }
      roots.set(target.id, r.stdout.trim());
      return r.stdout.trim();
    };
    const inside = (path: string, rr: string): boolean => path === rr || path.startsWith(`${rr}/`);

    const fileCheck = async (
      check: Extract<DrillCheck, { kind: "file" }>,
    ): Promise<DrillCheckResult> => {
      const out = (status: DrillCheckResult["status"], detail: string): DrillCheckResult => ({
        check,
        status,
        detail,
      });
      // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
      if (/[\u0000-\u001f\u007f]/.test(check.path))
        return out("failed", "the path has control characters");
      const rel = check.path.replace(/^\/+/, "");
      const candidate = `${root}/${rel}`;
      if (!inside(posix.normalize(candidate), root)) {
        return out("failed", `path escapes the unpacked root: ${check.path}`);
      }
      const rr = await realRoot();
      const real = await sh(`realpath -e -- ${q(candidate)}`);
      if (real.code !== 0) return out("failed", `file not found: ${check.path}`);
      const resolved = real.stdout.trim();
      if (!inside(resolved, rr)) {
        return out("failed", `path escapes the unpacked root: ${check.path}`);
      }
      if (check.sha256 !== undefined) {
        const sum = await sh(`sha256sum -- ${q(resolved)}`);
        if (sum.code !== 0) return out("failed", `file not found: ${check.path}`);
        return (sum.stdout.trim().split(/\s+/)[0] ?? "").toLowerCase() ===
          check.sha256.toLowerCase()
          ? out("passed", `file present, checksum matches: ${check.path}`)
          : out("failed", `checksum differs: ${check.path}`);
      }
      const isFile = await sh(`test -f ${q(resolved)}`);
      return isFile.code === 0
        ? out("passed", `file present: ${check.path}`)
        : out("failed", `not a regular file: ${check.path}`);
    };

    for (const check of checks) {
      if (check.kind === "unpack") {
        results.push({
          check,
          status: state.failure === null ? "passed" : "failed",
          detail: state.failure ?? state.detail,
        });
      } else if (state.failure !== null) {
        results.push({ check, status: "not-run", detail: "the archive was not unpacked" });
      } else if (check.kind === "file") {
        results.push(await fileCheck(check));
      } else if (check.kind === "command") {
        if (check.runAs !== undefined) {
          results.push({
            check,
            status: "failed",
            detail: "runAs is not supported: commands run as the drill account",
          });
          continue;
        }
        const exec: DrillExecFn = async (req) => {
          const ms = Math.min(
            req.timeoutSec * 1000,
            Math.max(deadline.getTime() - clock().getTime(), 1000),
          );
          const r = await sh(`cd ${q(root)} && exec ${req.argv.map(q).join(" ")}`, { ms });
          if (r.code === 127) return { kind: "not-found" };
          return { kind: "exited", exitCode: r.code ?? 255, stdout: r.stdout, stderr: r.stderr };
        };
        results.push(
          await runExecCheck(check, {
            exec,
            secrets,
            now: () => clock().getTime(),
            sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
          }),
        );
      } else {
        results.push({
          check,
          status: "failed",
          detail: `a ${check.kind} check is not supported by the archive adapter`,
        });
      }
    }
    return results;
  };

  return {
    kind: "ssh",
    capabilities: () => CAPABILITIES,
    location: () => location,
    prepare,
    async start(target) {
      inPool(target);
      await requireMarker(target.id);
    },
    probe,
    async teardown(target) {
      inPool(target);
      await guardedRemove(target.id);
      prepared.delete(target.id);
      roots.delete(target.id);
    },
    async listLeftovers() {
      const r = await sh(
        `for d in ${q(base)}/drill-*; do [ -f "$d/${MARKER}" ] && printf '%s\\n' "\${d##*/}"; done; true`,
      );
      if (r.code !== 0)
        throw new PortError("Unreachable", "the drill base folder cannot be listed");
      return r.stdout
        .split("\n")
        .map((n) => n.trim())
        .filter((n) => FOLDER.test(n))
        .map((id) => ({ id, label: `scratch folder ${id} on ${host}` }));
    },
    async hasFreeId() {
      return true;
    },
  };
};
