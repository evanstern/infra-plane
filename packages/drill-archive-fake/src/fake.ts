// Fake archive drill adapter (spec 082 D4, ADR-0047): an in-memory pool of scratch folders for tests
// and the demo. It never touches a host. Six archive file names stand for the six outcomes a drill
// can have; an archive it does not know passes when a fallback is set, else is NotFound.
import {
  type DrillArchiveBackup,
  type DrillArchiveLocation,
  type DrillArchivePort,
  type DrillBackup,
  type DrillCapabilities,
  type DrillCheck,
  type DrillCheckResult,
  type DrillExecFn,
  type DrillExecRequest,
  type DrillExecResult,
  type DrillPrepareOptions,
  type DrillTarget,
  isExecCheck,
  PortError,
  runExecCheck,
} from "@infra-plane/core";

/** The fixture archive file names, by outcome. */
export const FAKE_ARCHIVE_FILES = {
  /** Arrives, unpacks, and holds every file. */
  passes: "fake-archive-passes.tar.gz",
  /** Unpacks, but `/data/db.sqlite` is missing. */
  missingFile: "fake-archive-missing-file.tar.gz",
  /** The copy on the host does not match the sidecar. */
  changedInTransit: "fake-archive-changed.tar.gz",
  /** Holds a `../etc/passwd` entry, so it is never unpacked. */
  refusedEntry: "fake-archive-unsafe-entry.tar.gz",
  /** The drill host has too little room: `prepare` refuses with Conflict. */
  noSpace: "fake-archive-no-space.tar.gz",
  /** Passes its checks, but its teardown fails and leaves the folder behind. */
  teardownFails: "fake-archive-teardown-fails.tar.gz",
} as const;

/** One scripted command of the fake host: it matches when `when` appears in the argv joined by spaces. */
export interface FakeArchiveExecScript {
  readonly when: string;
  readonly result: DrillExecResult | ((req: DrillExecRequest) => DrillExecResult);
}

const exited = (exitCode: number, stdout = ""): DrillExecResult => ({
  kind: "exited",
  exitCode,
  stdout,
  stderr: "",
});

export const DEFAULT_ARCHIVE_EXEC_SCRIPTS: readonly FakeArchiveExecScript[] = [
  { when: "ls data", result: exited(0, "db.sqlite\n") },
  { when: "false", result: exited(1) },
];

interface Scenario {
  /** The unpack failure, or null when it unpacks. */
  readonly unpackFailure: string | null;
  /** Files in the unpacked root. */
  readonly files: readonly string[];
  readonly teardownFails: boolean;
  readonly noSpace: boolean;
}

const ALL_FILES = ["/data/db.sqlite", "/etc/app/app.conf"] as const;
const OK: Scenario = {
  unpackFailure: null,
  files: ALL_FILES,
  teardownFails: false,
  noSpace: false,
};

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  [FAKE_ARCHIVE_FILES.passes]: OK,
  [FAKE_ARCHIVE_FILES.missingFile]: { ...OK, files: ["/etc/app/app.conf"] },
  [FAKE_ARCHIVE_FILES.changedInTransit]: {
    ...OK,
    unpackFailure:
      "archive changed in transit: its checksum on the drill host differs from the sidecar",
  },
  [FAKE_ARCHIVE_FILES.refusedEntry]: {
    ...OK,
    unpackFailure: "refused entry ../etc/passwd: a .. path part; nothing was unpacked",
  },
  [FAKE_ARCHIVE_FILES.noSpace]: { ...OK, noSpace: true },
  [FAKE_ARCHIVE_FILES.teardownFails]: { ...OK, teardownFails: true },
};

const CAPABILITIES: DrillCapabilities = {
  sources: ["archive"],
  checks: ["unpack", "file", "command"],
  exec: true,
};

/** A folder name a drill may use; anything else is outside the pool. */
const FOLDER = /^drill-[A-Za-z0-9][A-Za-z0-9._+-]*$/;

export interface FakeArchiveDrillOptions {
  /** The drill host entity named in labels and the preview. Default `vm:9001`. */
  readonly host?: string;
  readonly base?: string;
  /** An archive the fixtures do not know is restored with this scenario; without it, NotFound. */
  readonly fallback?: keyof typeof FAKE_ARCHIVE_FILES;
  /** Folder names that exist without the drill marker, as a stand-in for someone else's folder. */
  readonly foreign?: readonly string[];
  /** The commands the fake host answers. Default `DEFAULT_ARCHIVE_EXEC_SCRIPTS`. */
  readonly exec?: readonly FakeArchiveExecScript[];
}

interface Live {
  readonly scenario: Scenario;
}

export const createFakeArchiveDrill = (opts: FakeArchiveDrillOptions = {}): DrillArchivePort => {
  const host = opts.host ?? "vm:9001";
  const location: DrillArchiveLocation = {
    host,
    base: opts.base ?? "/var/tmp/infra-plane-drills",
  };
  const foreign = new Set(opts.foreign ?? []);
  const live = new Map<string, Live>();
  const scripts = opts.exec ?? DEFAULT_ARCHIVE_EXEC_SCRIPTS;

  const inPool = (target: DrillTarget): Live | undefined => {
    if (!FOLDER.test(target.id)) {
      throw new PortError("Forbidden", `target ${target.id} is outside the drill base folder`);
    }
    return live.get(target.id);
  };

  const exec: DrillExecFn = async (req) => {
    const line = req.argv.join(" ");
    const script = scripts.find((s) => line.includes(s.when));
    if (!script) return { kind: "not-found" };
    return typeof script.result === "function" ? script.result(req) : script.result;
  };

  return {
    kind: "fake",
    capabilities: () => CAPABILITIES,
    location: () => location,

    async prepare(backup: DrillBackup, o: DrillPrepareOptions): Promise<DrillTarget> {
      if (backup.kind !== "archive") {
        throw new PortError("Invalid", `cannot restore a ${String(backup.kind)} backup`);
      }
      const named =
        opts.fallback === undefined ? undefined : SCENARIOS[FAKE_ARCHIVE_FILES[opts.fallback]];
      const scenario = SCENARIOS[(backup as DrillArchiveBackup).file] ?? named;
      if (!scenario) throw new PortError("NotFound", "the archive does not exist");
      const id = `drill-${o.planId.slice(o.planId.lastIndexOf(":") + 1)}`;
      if (!FOLDER.test(id)) throw new PortError("Invalid", "the plan id is not a safe folder name");
      if (scenario.noSpace) {
        throw new PortError("Conflict", "not enough space on the drill host");
      }
      if (live.has(id) || foreign.has(id)) {
        throw new PortError("Conflict", "a drill folder for this plan already exists");
      }
      live.set(id, { scenario });
      return { id, label: `scratch folder on ${host}` };
    },

    async start(target) {
      if (!inPool(target)) throw new PortError("NotFound", "the drill folder does not exist");
    },

    async probe(target, checks, _deadline, secrets = {}): Promise<DrillCheckResult[]> {
      const t = inPool(target);
      if (!t) throw new PortError("NotFound", "the drill folder does not exist");
      let virtual = Date.now();
      const results: DrillCheckResult[] = [];
      const unpacked = t.scenario.unpackFailure === null;
      for (const check of checks) {
        const done = (status: DrillCheckResult["status"], detail: string): DrillCheckResult => ({
          check: check as DrillCheck,
          status,
          detail,
        });
        if (check.kind === "unpack") {
          results.push(
            unpacked
              ? done("passed", "the archive arrived intact and unpacked")
              : done("failed", t.scenario.unpackFailure ?? "the archive did not unpack"),
          );
        } else if (!unpacked) {
          results.push(done("not-run", "the archive was not unpacked"));
        } else if (check.kind === "file") {
          const path = check.path.startsWith("/") ? check.path : `/${check.path}`;
          results.push(
            t.scenario.files.includes(path)
              ? done("passed", `file present: ${check.path}`)
              : done("failed", `file not found: ${check.path}`),
          );
        } else if (isExecCheck(check) && check.kind === "command") {
          results.push(
            await runExecCheck(check, {
              exec,
              secrets,
              now: () => virtual,
              sleep: async (ms) => {
                virtual += ms;
              },
              pauseMs: 2000,
            }),
          );
        } else {
          results.push(done("failed", `a ${check.kind} check is not supported by this adapter`));
        }
      }
      return results;
    },

    async teardown(target) {
      const t = inPool(target);
      if (foreign.has(target.id)) {
        throw new PortError("Forbidden", `target ${target.id} does not carry the drill marker`);
      }
      if (!t) return;
      if (t.scenario.teardownFails) {
        throw new PortError("Unreachable", `removing ${target.id} failed (fake scenario)`);
      }
      live.delete(target.id);
    },

    async listLeftovers() {
      return [...live.keys()].map((id) => ({
        id,
        label: `scratch folder ${id} on ${host}`,
      }));
    },

    async hasFreeId() {
      return true;
    },
  };
};
