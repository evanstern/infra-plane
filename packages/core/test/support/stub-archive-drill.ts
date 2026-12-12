// A scripted archive drill port for the gate tests (spec 082): a pool of scratch folders, an archive
// store the plan reads, and the backup runs the gate lists. The core cannot import the adapters.
import type { BackupService } from "../../src/app/backups.js";
import type { Backup } from "../../src/domain/backups.js";
import type {
  DrillArchivePort,
  DrillArchiveStore,
  DrillCheck,
  DrillCheckResult,
  DrillTarget,
} from "../../src/ports/drill-target.js";
import { PortError } from "../../src/ports/errors.js";
import { createStubDrill, type StubDrill } from "./stub-drill.js";

export interface StubArchiveDrill extends StubDrill, DrillArchivePort {
  /** Per-check status by key: `unpack`, `file` by path, `command`. Default passed. */
  failUnpack: string | null;
}

export const createStubArchiveDrill = (): StubArchiveDrill => {
  const base = createStubDrill();
  let seq = 0;
  const stub = base as StubArchiveDrill;
  stub.failUnpack = null;
  (stub as { kind: string }).kind = "stub-archive";
  stub.capabilities = () => ({
    sources: ["archive"],
    checks: ["unpack", "file", "command"],
    exec: true,
  });
  stub.location = () => ({ host: "vm:9001", base: "/var/tmp/infra-plane-drills" });
  stub.prepare = async (backup, opts) => {
    stub.calls.push(`prepare ${backup.id}`);
    stub.onCall?.("prepare");
    if (backup.kind !== "archive") throw new PortError("Invalid", "not an archive");
    if (stub.failRestore) throw new PortError("Conflict", "not enough space on the drill host");
    const t: DrillTarget = {
      id: `drill-${opts.planId}`,
      label: "scratch folder on vm:9001",
    };
    seq++;
    stub.live.set(t.id, t);
    return t;
  };
  stub.probe = async (t, checks: readonly DrillCheck[], _d, secrets) => {
    stub.secretsSeen.push({ ...(secrets ?? {}) });
    stub.calls.push(`probe ${t.id}`);
    let unpackFailed = false;
    return checks.map((check): DrillCheckResult => {
      const key = check.kind === "file" ? check.path : check.kind;
      if (check.kind === "unpack") {
        if (stub.failUnpack !== null) {
          unpackFailed = true;
          return { check, status: "failed", detail: stub.failUnpack };
        }
        return { check, status: "passed", detail: "unpacked" };
      }
      if (unpackFailed) return { check, status: "not-run", detail: "the archive was not unpacked" };
      const status = stub.checkStatus[key] ?? "passed";
      return { check, status, detail: `${key} ${status}` };
    });
  };
  void seq;
  return stub;
};

export interface ArchiveFixture {
  readonly id: string;
  readonly at: string;
  readonly sizeBytes?: number;
  readonly verification?: "verified" | "failed" | "unverified" | "pending";
  readonly sha256?: string;
}

/** The archive store the plan reads: `files` maps `<service>/<file>` to its size and sidecar hash. */
export const stubArchiveStore = (
  files: Map<string, { sizeBytes: number; sha256: string }>,
): DrillArchiveStore => ({
  describe: async (service, file) => files.get(`${service}/${file}`) ?? null,
  open: () => {
    throw new Error("the gate never opens an archive");
  },
});

/** Backup runs of an archive source, as `BackupService.runs()` serves them. */
export const archiveRuns = (service: string, fixtures: readonly ArchiveFixture[]): Backup[] =>
  fixtures.map((f) => ({
    id: f.id,
    sourceName: "archive",
    subject: `service:${service}` as const,
    at: new Date(f.at),
    outcome: "ok" as const,
    sizeBytes: f.sizeBytes ?? 1000,
    verification: {
      state: f.verification ?? "verified",
      reason: null,
      checkedAt: new Date(f.at),
    },
  }));

export const stubArchiveBackups = (
  runs: () => Backup[],
  record: BackupService["recordDrillProof"],
): Pick<BackupService, "state" | "recordDrillProof" | "runs"> =>
  ({
    state: () => ({
      sources: [
        { name: "archive", kind: "archive", reachable: true, lastReadAt: new Date(), error: null },
      ],
      subjects: [],
      readAt: new Date(),
    }),
    runs: () => ({ runs: runs(), unreachable: [] }),
    recordDrillProof: record,
  }) as never;
