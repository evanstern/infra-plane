import { backupStateSchema, restoreProofSchema, subjectDetailSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createBackupService } from "../src/app/backups.js";
import type { InventoryService } from "../src/app/inventory.js";
import { backupStateJson, restoreProofJson, subjectDetailJson } from "../src/app/surface-views.js";
import { DEFAULT_SUBJECTS_CONFIG } from "../src/domain/backups.js";
import { operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubBackupSource, sourceBackup } from "./support/stub-backup-source.js";

const now = new Date("2026-06-10T12:00:00Z");

const inventory: InventoryService = {
  start: () => undefined,
  stop: () => undefined,
  snapshot: () => ({
    nodes: [],
    vms: [
      {
        ref: { node: "n", vmid: 101 },
        name: "web",
        status: "running",
        lock: null,
        cpu: { used: 0, count: 1 },
        memory: { used: 0, max: 1 },
        disk: { used: null, max: 1 },
        uptimeSec: 0,
        configDigest: null,
        observedAt: now,
      },
    ],
    confirmedAt: now,
    stale: false,
  }),
  subscribe: () => () => undefined,
  refreshNow: async () => undefined,
};

describe("backup views", () => {
  it("parse against the wire schemas and keep the service's order", async () => {
    const src = createStubBackupSource("hv");
    src.backups = [
      sourceBackup("b1", "vm:101", new Date(now.getTime() - 3_600_000)),
      sourceBackup("b2", "vm:9999", new Date(now.getTime() - 7_200_000)),
    ];
    const svc = createBackupService({
      sources: [src],
      inventory,
      subjectsConfig: DEFAULT_SUBJECTS_CONFIG,
      store: createMiniStore(),
      clock: () => now,
    });
    await svc.refreshNow();
    const proof = await svc.recordProof(operator, "vm:101", {
      backupSourceName: "hv",
      backupId: "b1",
      performedAt: now,
      restoredTo: "scratch",
      checks: "boots",
      outcome: "passed",
      evidence: "",
    });
    // A fresh proof has no read-time flag.
    expect(restoreProofSchema.parse(restoreProofJson(proof)).backupGone).toBeUndefined();

    const state = backupStateSchema.parse(backupStateJson(svc.state()));
    expect(state.subjects.map((s) => s.subject.key)).toEqual(
      svc.state().subjects.map((s) => s.subject.key),
    );
    expect(state.readAt).toBe(now.toISOString());
    const web = state.subjects.find((s) => s.subject.key === "vm:101");
    expect(web?.proof.newestPassed?.backupGone).toBe(false);

    const detail = subjectDetailSchema.parse(subjectDetailJson(await svc.subject("vm:101")));
    expect(detail.proofs).toHaveLength(1);
    expect(detail.proofs[0]?.backupGone).toBe(false);
    expect(detail.recent.map((b) => b.id)).toEqual(["b1"]);
  });

  it("reads proof dates that a store returned as ISO strings", () => {
    const view = restoreProofJson({
      id: "urn:infra-plane:restore-proof:x",
      version: 1,
      createdAt: now,
      subject: "vm:101",
      backupSourceName: "hv",
      backupId: "b1",
      backupAt: "2026-06-01T00:00:00.000Z" as unknown as Date,
      performedAt: "2026-06-02T00:00:00.000Z" as unknown as Date,
      restoredTo: "x",
      checks: "y",
      outcome: "failed",
      evidence: "",
      author: { kind: "operator", actor: "op" },
    });
    expect(view.backupAt).toBe("2026-06-01T00:00:00.000Z");
    expect(view.performedAt).toBe("2026-06-02T00:00:00.000Z");
  });
});
