// A scripted DrillTargetPort for the gate and job tests, and a backup-service stand-in that writes
// proofs into the store. The core cannot import drill-fake (it depends on the core), so this is
// the core's own stub.
import type { BackupService } from "../../src/app/backups.js";
import { newId } from "../../src/domain/ids.js";
import {
  buildDrillProof,
  type RestoreProof,
  validateProofInput,
} from "../../src/domain/restore-proof.js";
import type {
  DrillCheck,
  DrillCheckResult,
  DrillSecrets,
  DrillTarget,
  DrillTargetPort,
} from "../../src/ports/drill-target.js";
import { PortError } from "../../src/ports/errors.js";
import type { RecordStorePort } from "../../src/ports/record-store.js";

export interface StubDrill extends DrillTargetPort {
  readonly calls: string[];
  readonly live: Map<string, DrillTarget>;
  /** Pool size; `prepare` throws Conflict when it is used up. */
  poolSize: number;
  failRestore: boolean;
  failStart: boolean;
  /** Per-check status by check kind (`file` by path), default passed. */
  checkStatus: Record<string, DrillCheckResult["status"]>;
  failTeardown: boolean;
  /** Whether `capabilities().exec` is true. Default true. */
  exec: boolean;
  /** The secrets each probe was handed (spec 067). */
  readonly secretsSeen: DrillSecrets[];
  /** Called at the start of every port call; lets a test act mid-apply. */
  onCall?: (name: string) => void;
}

export const createStubDrill = (): StubDrill => {
  let seq = 0;
  const stub: StubDrill = {
    kind: "stub",
    calls: [],
    live: new Map(),
    poolSize: 2,
    failRestore: false,
    failStart: false,
    checkStatus: {},
    failTeardown: false,
    exec: true,
    secretsSeen: [],
    capabilities: () => ({
      sources: ["hypervisor-vm"],
      checks: ["boot", "agent", "file"],
      exec: stub.exec,
    }),
    hasFreeId: async () => stub.live.size < stub.poolSize,
    freeId: async () => (stub.live.size < stub.poolSize ? String(9900 + seq) : null),
    isIdFree: async (id) => !stub.live.has(id),
    async prepare(backup, o) {
      stub.calls.push(`prepare ${backup.id}`);
      stub.onCall?.("prepare");
      if (stub.failRestore) throw new PortError("Invalid", "restore failed (stub)");
      if (stub.live.size >= stub.poolSize) throw new PortError("Conflict", "no free drill VM id");
      if (o.targetId !== undefined && stub.live.has(o.targetId)) {
        throw new PortError("Conflict", "the drill VM id is taken (stub)");
      }
      const id = o.targetId ?? String(9900 + seq++);
      const t = { id, label: `drill-${id}` };
      stub.live.set(t.id, t);
      return t;
    },
    async start(t) {
      stub.calls.push(`start ${t.id}`);
      stub.onCall?.("start");
      if (stub.failStart) throw new PortError("Invalid", "start failed (stub)");
    },
    async probe(t, checks: readonly DrillCheck[], _deadline, secrets) {
      stub.secretsSeen.push({ ...(secrets ?? {}) });
      stub.calls.push(`probe ${t.id}`);
      stub.onCall?.("probe");
      return checks.map((check): DrillCheckResult => {
        const key = check.kind === "file" ? check.path : check.kind;
        const status = stub.checkStatus[key] ?? "passed";
        return { check, status, detail: `${key} ${status}` };
      });
    },
    async teardown(t) {
      stub.calls.push(`teardown ${t.id}`);
      stub.onCall?.("teardown");
      if (stub.failTeardown) throw new PortError("Unreachable", "teardown failed (stub)");
      stub.live.delete(t.id);
    },
    listLeftovers: async () => [...stub.live.values()],
  };
  return stub;
};

/** What `GateOptions.drill.backups` needs: one hypervisor source, and proofs stored for real. */
export const stubDrillBackups = (
  store: RecordStorePort,
  clock: () => Date,
  sourceName = "hv",
): Pick<BackupService, "state" | "recordDrillProof"> =>
  ({
    state: () => ({
      sources: [
        { name: sourceName, kind: "hypervisor", reachable: true, lastReadAt: clock(), error: null },
      ],
      subjects: [],
      readAt: clock(),
    }),
    recordDrillProof: async (
      planId: string,
      key: string,
      input: Parameters<typeof validateProofInput>[0],
    ) => {
      const valid = validateProofInput(input, clock());
      const record: RestoreProof = buildDrillProof({
        planId,
        subject: key,
        input: valid,
        backupAt: new Date("2025-12-31T00:00:00Z"),
        now: clock(),
      });
      await store.put("restore-proof", { ...record, id: record.id ?? newId("restore-proof") });
      return record;
    },
  }) as unknown as Pick<BackupService, "state" | "recordDrillProof">;
