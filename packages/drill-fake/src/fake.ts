// Fake restore-drill adapter (ADR-0040): an in-memory pool for tests and the demo. It never
// touches a hypervisor. Four fixtures stand for the four outcomes a drill can have.
import { createHash } from "node:crypto";
import {
  DRILL_CHECK_KINDS,
  type DrillBackup,
  type DrillCapabilities,
  type DrillCheck,
  type DrillCheckResult,
  type DrillExecFn,
  type DrillExecRequest,
  type DrillExecResult,
  type DrillPrepareOptions,
  type DrillTarget,
  type DrillTargetPort,
  isExecCheck,
  PortError,
  runExecCheck,
} from "@infra-plane/core";

/** The fixture backups, by id. */
export const FAKE_DRILL_BACKUPS = {
  /** Boots, answers on the guest agent, and holds every file. */
  passes: "fake-drill-backup:passes",
  /** Boots, but a declared file is missing. */
  missingFile: "fake-drill-backup:missing-file",
  /** Boots, but the guest agent never answers. */
  noAgent: "fake-drill-backup:no-agent",
  /** Passes its checks, but its teardown fails and leaves the target behind. */
  teardownFails: "fake-drill-backup:teardown-fails",
} as const;

/**
 * One scripted command of the fake guest (spec 067). It matches a request when `when` appears in
 * the argv joined by spaces. `steps` are the answers in order, the last one repeating, so a slow
 * service is `[failing, failing, passing]`. A step may be a function of the request, for example to
 * demand a password in `env`.
 */
export interface FakeExecScript {
  readonly when: string;
  readonly steps: readonly (DrillExecResult | ((req: DrillExecRequest) => DrillExecResult))[];
}

/** Helpers for writing scripts. */
export const fakeExit = (exitCode: number, stdout = "", stderr = ""): DrillExecResult => ({
  kind: "exited",
  exitCode,
  stdout,
  stderr,
});
export const FAKE_EXEC_MISSING: DrillExecResult = { kind: "not-found" };

/** The demo guest: a database with an orders table, a healthy app, and a stopped backup agent. */
export const DEMO_EXEC_SCRIPTS: readonly FakeExecScript[] = [
  { when: "select count(*) from orders", steps: [fakeExit(0, "1824\n")] },
  { when: "http://localhost:8080/health", steps: [fakeExit(0, "ok\n200")] },
  { when: "systemctl is-active backup-agent", steps: [fakeExit(3, "inactive\n")] },
];

/** The default pool of target ids. */
export const FAKE_DRILL_POOL: readonly string[] = ["9900", "9901", "9902", "9903"];

interface Scenario {
  readonly agent: boolean;
  /** Path -> file content. A path that is absent does not exist. */
  readonly files: Readonly<Record<string, string>>;
  readonly teardownFails: boolean;
}

const FILES = { "/etc/app/app.conf": "demo content", "/var/db/app.db": "demo database" };

const SCENARIOS: Readonly<Record<string, Scenario>> = {
  [FAKE_DRILL_BACKUPS.passes]: { agent: true, files: FILES, teardownFails: false },
  [FAKE_DRILL_BACKUPS.missingFile]: {
    agent: true,
    files: { "/var/db/app.db": FILES["/var/db/app.db"] },
    teardownFails: false,
  },
  [FAKE_DRILL_BACKUPS.noAgent]: { agent: false, files: FILES, teardownFails: false },
  [FAKE_DRILL_BACKUPS.teardownFails]: { agent: true, files: FILES, teardownFails: true },
};

const CAPABILITIES: DrillCapabilities = {
  sources: ["hypervisor-vm"],
  checks: DRILL_CHECK_KINDS,
  exec: true,
};

export interface FakeDrillTargetOptions {
  /** Target ids the adapter may use. Default `FAKE_DRILL_POOL`. */
  readonly pool?: readonly string[];
  /**
   * The demo's seeding (spec 049): a backup id the fixtures do not know is restored with the
   * scenario named for its VM here, else with `fallback`. Without either, an unknown backup is
   * `NotFound`, as the contract says.
   */
  readonly byVmid?: Readonly<Record<number, keyof typeof FAKE_DRILL_BACKUPS>>;
  readonly fallback?: keyof typeof FAKE_DRILL_BACKUPS;
  /** Pool ids that hold a target without the drill marker, as a stand-in for someone else's VM. */
  readonly foreign?: readonly string[];
  /** The commands the fake guest answers (spec 067). Default `DEMO_EXEC_SCRIPTS`. */
  readonly exec?: readonly FakeExecScript[];
  /** Pause between attempts of a check, on a virtual clock (nothing really waits). */
  readonly pauseMs?: number;
  /** Clock the deadline is compared with. Default: wall time. */
  readonly clock?: () => Date;
}

interface Live {
  readonly scenario: Scenario;
  started: boolean;
  /** How many times each script has answered, for its `steps`. */
  readonly used: Map<FakeExecScript, number>;
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

export const createFakeDrillTarget = (opts: FakeDrillTargetOptions = {}): DrillTargetPort => {
  const clock = opts.clock ?? (() => new Date());
  const pool = opts.pool ?? FAKE_DRILL_POOL;
  const foreign = new Set(opts.foreign ?? []);
  const live = new Map<string, Live>();
  const scripts = opts.exec ?? DEMO_EXEC_SCRIPTS;

  const inPool = (target: DrillTarget): Live | undefined => {
    if (!pool.includes(target.id)) {
      throw new PortError("Forbidden", `target ${target.id} is outside the drill pool`);
    }
    return live.get(target.id);
  };
  const label = (id: string): DrillTarget => ({ id, label: `drill-${id}` });

  return {
    kind: "fake",
    capabilities: () => CAPABILITIES,

    async prepare(backup: DrillBackup, popts: DrillPrepareOptions): Promise<DrillTarget> {
      if (backup.kind !== "hypervisor-vm") {
        throw new PortError("Invalid", `cannot restore a ${String(backup.kind)} backup`);
      }
      const named = opts.byVmid?.[backup.vmid] ?? opts.fallback;
      const scenario =
        SCENARIOS[backup.id] ??
        (named === undefined ? undefined : SCENARIOS[FAKE_DRILL_BACKUPS[named]]);
      if (!scenario) throw new PortError("NotFound", "the backup does not exist");
      const isFree = (id: string): boolean => !live.has(id) && !foreign.has(id);
      if (popts.targetId !== undefined) {
        if (!pool.includes(popts.targetId)) {
          throw new PortError("Forbidden", `target ${popts.targetId} is outside the drill pool`);
        }
        if (!isFree(popts.targetId)) {
          throw new PortError("Conflict", `the drill VM id ${popts.targetId} is taken`);
        }
      }
      const free = popts.targetId ?? pool.find(isFree);
      if (free === undefined) throw new PortError("Conflict", "no free drill VM id");
      live.set(free, { scenario, started: false, used: new Map() });
      return label(free);
    },

    async start(target) {
      const t = inPool(target);
      if (!t) throw new PortError("NotFound", "the drill target does not exist");
      t.started = true;
    },

    async probe(target, checks, deadline, secrets = {}): Promise<DrillCheckResult[]> {
      const t = inPool(target);
      if (!t) throw new PortError("NotFound", "the drill target does not exist");
      const results: DrillCheckResult[] = [];
      let agentUp = true;
      let virtual = clock().getTime();
      const exec: DrillExecFn = async (req) =>
        t.scenario.agent ? answer(t, scripts, req) : { kind: "no-agent" };
      for (const check of checks) {
        if (isExecCheck(check)) {
          results.push(
            agentUp
              ? await runExecCheck(check, {
                  exec,
                  secrets,
                  now: () => virtual,
                  sleep: async (ms) => {
                    virtual += ms;
                  },
                  pauseMs: opts.pauseMs ?? 2000,
                })
              : { check, status: "not-run", detail: "no guest agent" },
          );
          continue;
        }
        results.push(run(check, t, deadline, agentUp, clock));
        const last = results[results.length - 1];
        if (check.kind === "boot" && last?.status !== "passed") agentUp = false;
        if (check.kind === "agent" && last?.status !== "passed") agentUp = false;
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
        throw new PortError("Unreachable", `teardown of ${target.id} failed (fake scenario)`);
      }
      live.delete(target.id);
    },

    async listLeftovers() {
      return [...live.keys()].map(label);
    },

    async freeId() {
      return pool.find((id) => !live.has(id) && !foreign.has(id)) ?? null;
    },

    async isIdFree(id: string) {
      return pool.includes(id) && !live.has(id) && !foreign.has(id);
    },

    async hasFreeId() {
      return pool.some((id) => !live.has(id) && !foreign.has(id));
    },
  };
};

/** The scripted answer to one command; an unscripted command is a program that does not exist. */
const answer = (
  t: Live,
  scripts: readonly FakeExecScript[],
  req: DrillExecRequest,
): DrillExecResult => {
  const line = req.argv.join(" ");
  const script = scripts.find((s) => line.includes(s.when));
  if (!script) return { kind: "not-found" };
  const n = t.used.get(script) ?? 0;
  t.used.set(script, n + 1);
  const step = script.steps[Math.min(n, script.steps.length - 1)];
  if (step === undefined) return { kind: "not-found" };
  return typeof step === "function" ? step(req) : step;
};

const run = (
  check: DrillCheck,
  t: Live,
  deadline: Date,
  agentUp: boolean,
  now: () => Date,
): DrillCheckResult => {
  const done = (status: DrillCheckResult["status"], detail: string): DrillCheckResult => ({
    check,
    status,
    detail,
  });
  if (deadline.getTime() <= now().getTime()) return done("failed", "the deadline passed");
  switch (check.kind) {
    case "boot":
      return t.started
        ? done("passed", "the VM is running")
        : done("failed", "the VM is not running");
    case "agent":
      if (!agentUp) return done("not-run", "the VM is not running");
      return t.scenario.agent
        ? done("passed", "the guest agent answered")
        : done("failed", "the guest agent did not answer");
    case "unpack":
      return done("failed", "an unpack check is for archive drills");
    case "command":
    case "http":
    case "database":
      return done("failed", "an in-guest check is run through exec");
    case "file": {
      if (!agentUp) return done("not-run", "no guest agent");
      const content = t.scenario.files[check.path];
      if (content === undefined) return done("failed", `file not found: ${check.path}`);
      if (check.sha256 !== undefined && sha256(content) !== check.sha256.toLowerCase()) {
        return done("failed", `checksum differs: ${check.path}`);
      }
      return done("passed", `file present: ${check.path}`);
    }
  }
};
