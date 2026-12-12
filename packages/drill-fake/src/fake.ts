// Fake restore-drill adapter (ADR-0040): an in-memory pool for tests and the demo. It never
// touches a hypervisor. Four fixtures stand for the four outcomes a drill can have.
import { createHash } from "node:crypto";
import {
  DRILL_CHECK_KINDS,
  type DrillBackup,
  type DrillCapabilities,
  type DrillCheck,
  type DrillCheckResult,
  type DrillPrepareOptions,
  type DrillTarget,
  type DrillTargetPort,
  PortError,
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
}

interface Live {
  readonly scenario: Scenario;
  started: boolean;
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

export const createFakeDrillTarget = (opts: FakeDrillTargetOptions = {}): DrillTargetPort => {
  const pool = opts.pool ?? FAKE_DRILL_POOL;
  const foreign = new Set(opts.foreign ?? []);
  const live = new Map<string, Live>();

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

    async prepare(backup: DrillBackup, _opts: DrillPrepareOptions): Promise<DrillTarget> {
      if (backup.kind !== "hypervisor-vm") {
        throw new PortError("Invalid", `cannot restore a ${String(backup.kind)} backup`);
      }
      const named = opts.byVmid?.[backup.vmid] ?? opts.fallback;
      const scenario =
        SCENARIOS[backup.id] ??
        (named === undefined ? undefined : SCENARIOS[FAKE_DRILL_BACKUPS[named]]);
      if (!scenario) throw new PortError("NotFound", "the backup does not exist");
      const free = pool.find((id) => !live.has(id) && !foreign.has(id));
      if (free === undefined) throw new PortError("Conflict", "no free drill VM id");
      live.set(free, { scenario, started: false });
      return label(free);
    },

    async start(target) {
      const t = inPool(target);
      if (!t) throw new PortError("NotFound", "the drill target does not exist");
      t.started = true;
    },

    async probe(target, checks, deadline): Promise<DrillCheckResult[]> {
      const t = inPool(target);
      if (!t) throw new PortError("NotFound", "the drill target does not exist");
      const results: DrillCheckResult[] = [];
      let agentUp = true;
      for (const check of checks) {
        results.push(run(check, t, deadline, agentUp));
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

    async hasFreeId() {
      return pool.some((id) => !live.has(id) && !foreign.has(id));
    },
  };
};

const run = (check: DrillCheck, t: Live, deadline: Date, agentUp: boolean): DrillCheckResult => {
  const done = (status: DrillCheckResult["status"], detail: string): DrillCheckResult => ({
    check,
    status,
    detail,
  });
  if (deadline.getTime() <= Date.now()) return done("failed", "the deadline passed");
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
