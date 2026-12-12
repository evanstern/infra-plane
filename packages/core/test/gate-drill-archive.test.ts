// Spec 082 T001: drill.run on a service subject (D1, D5, D6, D7): archive choice and refusals, the
// fingerprint and drift, the preview wording, the apply paths (pass, failed check, refused entry,
// space, teardown failure), the cleanup of a left folder, the service list and leftovers, and the
// propose job. The VM drills of spec 049 keep their own tests.
import { describe, expect, it } from "vitest";
import { createDrillProposeJob } from "../src/app/drills/job.js";
import { createDrillService } from "../src/app/drills/service.js";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import type { RestoreProof } from "../src/domain/restore-proof.js";
import { type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import {
  type ArchiveFixture,
  archiveRuns,
  createStubArchiveDrill,
  type StubArchiveDrill,
  stubArchiveBackups,
  stubArchiveStore,
} from "./support/stub-archive-drill.js";
import { stubDrillBackups } from "./support/stub-drill.js";

const GB = 1024 ** 3;
const SUBJECT = "service:photos";
const OLD = "photos/photos-2026-12-01.tar.gz";
const NEW = "photos/photos-2026-12-02.tar.gz";

interface Setup {
  h: Harness;
  drill: StubArchiveDrill;
  fixtures: ArchiveFixture[];
  files: Map<string, { sizeBytes: number; sha256: string }>;
}

const CHECKS = [{ kind: "unpack" }, { kind: "file", path: "/data/db.sqlite" }];

const setup = (over: { maxBytes?: number; checks?: unknown } = {}): Setup => {
  const drill = createStubArchiveDrill();
  const fixtures: ArchiveFixture[] = [
    { id: OLD, at: "2026-12-01T00:00:00Z" },
    { id: NEW, at: "2026-12-02T00:00:00Z", sizeBytes: 2 * GB },
  ];
  const files = new Map([
    [OLD, { sizeBytes: 1000, sha256: "a".repeat(64) }],
    [NEW, { sizeBytes: 2 * GB, sha256: "b".repeat(64) }],
  ]);
  let h!: Harness;
  h = makeHarness({
    drill: {
      checksFor: () => ({ checks: (over.checks ?? CHECKS) as never, bootTimeoutSec: 120 }),
      backups: stubArchiveBackups(
        () => archiveRuns("photos", fixtures),
        (planId, key, input) =>
          stubDrillBackups(h.store, h.now).recordDrillProof(planId, key, input),
      ),
      archive: { port: drill, store: stubArchiveStore(files), maxBytes: over.maxBytes ?? 50 * GB },
    },
  });
  return { h, drill, fixtures, files };
};

const messageOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return `${e.code}: ${e.message}`;
    throw e;
  }
  return "no error";
};

const planRun = (h: Harness, params: Record<string, unknown> = {}) =>
  h.gate.planChange(opCaller, { action: "drill.run", params: { subject: SUBJECT, ...params } });

const run = async (h: Harness, plan: PlanRecord): Promise<PlanRecord> => {
  const approved = await h.gate.approve(operator, "Op", plan.id, plan.version);
  await h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
  await h.gate.idle();
  return h.gate.getPlan(plan.id);
};

const proofs = async (h: Harness): Promise<RestoreProof[]> =>
  (await h.store.query<RestoreProof>("restore-proof", {}, { limit: 50 })).items;

describe("drill.run plan for a service", () => {
  it("picks the newest verified archive and freezes archive facts into the fingerprint (D5)", async () => {
    const { h, fixtures } = setup();
    fixtures.push({
      id: "photos/photos-2026-12-03.tar.gz",
      at: "2026-12-03T00:00:00Z",
      verification: "unverified",
    });
    const p = await planRun(h);
    expect(p.status).toBe("pending");
    expect(p.vmid).toBeNull();
    expect(p.target).toMatchObject({ kind: "drill", name: "photos", subject: SUBJECT });
    expect(p.params).toMatchObject({ subject: SUBJECT, backupId: NEW });
    expect(p.fingerprint).toMatchObject({
      backupId: NEW,
      backupExists: true,
      archiveSize: 2 * GB,
      archiveSha256: "b".repeat(64),
    });
    expect(p.steps.map((s) => s.kind)).toEqual([
      "drill.restore",
      "drill.start",
      "drill.check",
      "drill.record",
      "drill.teardown",
    ]);
    expect(p.steps[0]?.params).toMatchObject({
      backup: {
        kind: "archive",
        service: "photos",
        file: "photos-2026-12-02.tar.gz",
        sha256: "b".repeat(64),
      },
    });
  });

  it("names the host, the folder, the archive and its size, the tool and that no service starts (D6)", async () => {
    const { h } = setup();
    const p = await planRun(h);
    for (const word of [
      "vm:9001",
      `/var/tmp/infra-plane-drills/drill-${p.id}`,
      "photos-2026-12-02.tar.gz",
      "2.0 GB",
      "tar and gzip",
      "No service is started",
      "file /data/db.sqlite",
    ]) {
      expect(p.expectedResult).toContain(word);
    }
  });

  it("takes the named archive, and refuses one that is unverified, missing or too big", async () => {
    const { h, fixtures } = setup({ maxBytes: GB });
    fixtures.push({
      id: "photos/photos-bad.tar.gz",
      at: "2026-12-04T00:00:00Z",
      verification: "failed",
    });
    expect((await planRun(h, { backupId: OLD })).params.backupId).toBe(OLD);
    expect(await messageOf(planRun(h, { backupId: "photos/photos-bad.tar.gz" }))).toContain(
      "precheck-failed",
    );
    expect(await messageOf(planRun(h, { backupId: "photos/none.tar.gz" }))).toContain(
      "has no archive",
    );
    const big = await messageOf(planRun(h, { backupId: NEW }));
    expect(big).toContain("IP_DRILL_ARCHIVE_MAX_GB");
  });

  it("refuses when no archive has a verified sidecar", async () => {
    const { h, fixtures } = setup();
    for (const f of fixtures as { verification?: string }[]) f.verification = "unverified";
    expect(await messageOf(planRun(h))).toMatch(/precheck-failed: .*no verified archive/);
  });

  it("refuses an archive format no driver reads, naming the file", async () => {
    const { h, fixtures, files } = setup();
    fixtures.length = 0;
    fixtures.push({ id: "photos/photos.7z", at: "2026-12-05T00:00:00Z" });
    files.set("photos/photos.7z", { sizeBytes: 10, sha256: "c".repeat(64) });
    const m = await messageOf(planRun(h));
    expect(m).toContain("photos.7z");
    expect(m).toContain(".tar.gz");
  });

  it("refuses an unsupported check kind and an unknown service form", async () => {
    const { h } = setup({
      checks: [{ kind: "unpack" }, { kind: "http", url: "http://localhost/" }],
    });
    expect(await messageOf(planRun(h))).toContain("unsupported");
    expect(await messageOf(planRun(h, { subject: "service:../x" }))).toContain("bad-input");
  });

  it("is unsupported without an archive adapter", async () => {
    const h = makeHarness();
    expect(await messageOf(planRun(h))).toContain("unsupported");
  });
});

describe("drill.run apply for a service", () => {
  it("passes: restores, checks, records a proof restored to the scratch folder, tears down", async () => {
    const { h, drill } = setup();
    const done = await run(h, await planRun(h));
    expect(done.outcome).toBe("succeeded");
    expect(drill.calls.map((c) => c.split(" ")[0])).toEqual([
      "prepare",
      "start",
      "probe",
      "teardown",
    ]);
    expect(drill.live.size).toBe(0);
    const [proof] = await proofs(h);
    expect(proof).toMatchObject({
      subject: SUBJECT,
      backupId: NEW,
      outcome: "passed",
      restoredTo: "scratch folder on vm:9001",
      author: { kind: "drill", planId: done.id },
    });
  });

  it("a refused entry is a failed proof naming it, the folder is removed", async () => {
    const { h, drill } = setup();
    drill.failUnpack = "refused entry ../etc/passwd: a .. path part";
    const done = await run(h, await planRun(h));
    expect(done.outcome).toBe("succeeded");
    const [proof] = await proofs(h);
    expect(proof?.outcome).toBe("failed");
    expect(proof?.evidence).toContain("../etc/passwd");
    expect(proof?.checks).toContain("file /data/db.sqlite: not-run");
    expect(drill.live.size).toBe(0);
  });

  it("not enough space fails the restore with no proof and no folder", async () => {
    const { h, drill } = setup();
    drill.failRestore = true;
    const done = await run(h, await planRun(h));
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.message).toContain("not enough space on the drill host");
    expect(await proofs(h)).toHaveLength(0);
    expect(drill.live.size).toBe(0);
  });

  it("a failed teardown leaves the folder and fails the plan after the proof", async () => {
    const { h, drill } = setup();
    drill.failTeardown = true;
    const done = await run(h, await planRun(h));
    expect(done.steps[4]?.status).toBe("failed");
    expect(await proofs(h)).toHaveLength(1);
    expect(drill.live.size).toBe(1);
  });

  it("is drift when the archive changed between plan and apply", async () => {
    const { h, files } = setup();
    const plan = await planRun(h);
    files.set(NEW, { sizeBytes: 2 * GB, sha256: "d".repeat(64) });
    const approved = await h.gate.approve(operator, "Op", plan.id, plan.version);
    expect(await messageOf(h.gate.applyChange(opCaller, approved.id, { waitSec: 5 }))).toContain(
      "archiveSha256",
    );
    files.delete(NEW);
    expect((await h.gate.getPlan(plan.id)).status).toBe("invalid");
  });
});

describe("service drills in the service, the leftovers and the job", () => {
  it("lists service drills by subject, and reports a left folder to clean up (D7)", async () => {
    const { h, drill } = setup();
    drill.failTeardown = true;
    const done = await run(h, await planRun(h));
    const service = createDrillService({
      store: h.store,
      archive: { port: drill },
      declarations: [{ subject: SUBJECT, bootTimeoutSec: 120, files: [] }],
      clock: h.now,
    });
    const listed = await service.list(SUBJECT);
    expect(listed.drills).toHaveLength(1);
    expect(listed.drills[0]).toMatchObject({
      planId: done.id,
      subject: SUBJECT,
      backupId: NEW,
      teardownFailed: true,
    });
    expect((await service.list("vm:101")).drills).toHaveLength(0);
    expect(service.kinds()).toEqual({ vm: false, archive: true });
    const left = await service.leftovers();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({
      targetId: `drill-${done.id}`,
      planId: done.id,
      source: "archive",
    });

    // The clean-up plan removes it through the archive port.
    drill.failTeardown = false;
    const cleanup = await h.gate.planChange(opCaller, {
      action: "drill.cleanup",
      params: { targetId: `drill-${done.id}` },
    });
    expect(cleanup.params).toMatchObject({ targetId: `drill-${done.id}`, pool: "archive" });
    await run(h, cleanup);
    expect(drill.live.size).toBe(0);
  });

  it("the propose job plans a drill for a declared service with a stale proof", async () => {
    const { h, drill } = setup();
    const service = createDrillService({
      store: h.store,
      archive: { port: drill },
      declarations: [{ subject: SUBJECT, bootTimeoutSec: 120, files: [] }],
      clock: h.now,
    });
    const job = createDrillProposeJob({
      gate: h.gate,
      drills: service,
      backups: {
        state: () =>
          ({
            sources: [],
            subjects: [{ subject: { key: SUBJECT }, flags: ["unproven"] }],
            readAt: null,
          }) as never,
      },
    });
    const first = (await job.run({} as never, {} as never)) as { summary: string };
    expect(first.summary).toContain(`proposed 1: ${SUBJECT}`);
    const again = (await job.run({} as never, {} as never)) as { summary: string };
    expect(again.summary).toContain("a drill plan is already open");
  });
});
