// Spec 081 SC3, SC4 and SC5 at the gate: the size estimate and its warning, the override that
// every approval path must carry, and plans without a warning that approve as before.
import { approvalSchema, planSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { type ApprovalRecord, isGateError, type VmBackupDisk } from "../src/index.js";
import { type Harness, makeHarness, opCaller, operator } from "./support/harness.js";

const GB = 1e9;

const disk = (key: string, sizeBytes: number | null): VmBackupDisk => ({
  key,
  sizeBytes,
  included: true,
  backupOption: null,
  physical: false,
});

const setup = (
  over: { limit?: number; disks?: VmBackupDisk[]; lastBytes?: number | null } = {},
) => {
  const h = makeHarness({
    backupDefaultStorage: "store1",
    ...(over.limit === undefined ? { backupWarnBytes: 200 * GB } : { backupWarnBytes: over.limit }),
  });
  h.hv.caps = { ...h.hv.caps, backups: { list: true, create: true } };
  h.hv.backupDiskFacts.set(101, over.disks ?? [disk("scsi0", 100 * GB)]);
  if (over.lastBytes !== undefined && over.lastBytes !== null) {
    h.hv.backupList = [
      {
        id: "store1:backup/vzdump-101",
        vmid: 101,
        node: "node-a",
        storage: "store1",
        at: new Date("2025-12-31T00:00:00Z"),
        outcome: "ok",
        sizeBytes: over.lastBytes,
        verification: null,
      },
    ];
  }
  return h;
};

const plan = (h: Harness) =>
  h.gate.planChange(opCaller, { action: "vm.backup", vmid: 101, params: {} });

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

describe("the estimate and the warning (SC3)", () => {
  it("an estimate above the limit puts backup.too-big on the plan, with the estimate and the limit", async () => {
    const p = await plan(setup({ disks: [disk("scsi0", 250 * GB)] }));
    expect(p.warnings).toEqual([{ code: "backup.too-big", message: expect.any(String) }]);
    expect(p.warnings?.[0]?.message).toContain("250.0 GB");
    expect(p.warnings?.[0]?.message).toContain("200.0 GB");
    expect(p.backupEstimate).toEqual({ bytes: 250 * GB, basis: "disk-sizes" });
  });

  it("an estimate at the limit carries no warning; one byte over does", async () => {
    expect((await plan(setup({ disks: [disk("scsi0", 200 * GB)] }))).warnings).toBeUndefined();
    expect((await plan(setup({ disks: [disk("scsi0", 200 * GB + 1)] }))).warnings).toHaveLength(1);
  });

  it("the estimate is the smaller of the newest backup and the disk sizes, and says which", async () => {
    const small = await plan(setup({ disks: [disk("scsi0", 400 * GB)], lastBytes: 10 * GB }));
    expect(small.backupEstimate).toEqual({ bytes: 10 * GB, basis: "last-backup" });
    expect(small.warnings).toBeUndefined();
    expect(small.expectedResult).toContain("the newest backup");
    const big = await plan(setup({ disks: [disk("scsi0", 50 * GB)], lastBytes: 300 * GB }));
    expect(big.backupEstimate).toEqual({ bytes: 50 * GB, basis: "disk-sizes" });
  });

  it("with an unreadable disk size only the newest backup counts; with neither there is no estimate", async () => {
    const a = await plan(setup({ disks: [disk("scsi0", null)], lastBytes: 250 * GB }));
    expect(a.backupEstimate).toEqual({ bytes: 250 * GB, basis: "last-backup" });
    expect(a.warnings).toHaveLength(1);
    const b = await plan(setup({ disks: [disk("scsi0", null)] }));
    expect(b.backupEstimate).toBeUndefined();
    expect(b.warnings).toBeUndefined();
    expect(b.expectedResult).toContain("No size estimate is known");
  });

  it("a limit of 0 turns the warning off", async () => {
    const p = await plan(setup({ limit: 0, disks: [disk("scsi0", 900 * GB)] }));
    expect(p.warnings).toBeUndefined();
  });

  it("skipped disks do not count in the estimate", async () => {
    const h = setup({
      disks: [
        disk("scsi0", 50 * GB),
        { ...disk("scsi1", 900 * GB), included: false, backupOption: "off" },
      ],
    });
    expect((await plan(h)).backupEstimate).toEqual({ bytes: 50 * GB, basis: "disk-sizes" });
  });
});

describe("the override (SC4)", () => {
  const big = () => setup({ disks: [disk("scsi0", 250 * GB)] });

  it("refuses an approval that does not name the warning, through the gate function itself", async () => {
    const h = big();
    const p = await plan(h);
    expect(await codeOf(h.gate.approve(operator, "Op", p.id, p.version))).toBe(
      "plan.warning-not-overridden",
    );
    expect(
      await codeOf(h.gate.approve(operator, "Op", p.id, p.version, { overrideWarnings: [] })),
    ).toBe("plan.warning-not-overridden");
    expect(
      await codeOf(
        h.gate.approve(operator, "Op", p.id, p.version, { overrideWarnings: ["other.code"] }),
      ),
    ).toBe("plan.warning-not-overridden");
    expect((await h.gate.getPlan(p.id)).status).toBe("pending");
  });

  it("refuses a chat approval even when the codes are sent, and points to the plan page", async () => {
    const h = big();
    const p = await plan(h);
    try {
      await h.gate.approve(operator, "Op", p.id, p.version, {
        via: "chat",
        overrideWarnings: ["backup.too-big"],
      });
      expect.unreachable();
    } catch (e) {
      expect(isGateError(e) && e.code).toBe("plan.warning-not-overridden");
      expect((e as Error).message).toContain("plan page");
    }
  });

  it("approves from the plan page with the override, and the record holds the code", async () => {
    const h = big();
    const p = await plan(h);
    const approved = await h.gate.approve(operator, "Op", p.id, p.version, {
      via: "plan-page",
      overrideWarnings: ["backup.too-big"],
    });
    expect(approved.status).toBe("approved");
    const record = await h.store.get<ApprovalRecord>("approval", approved.approvalId as string);
    expect(record?.overriddenWarnings).toEqual(["backup.too-big"]);
  });

  it("a rejection needs no override", async () => {
    const h = big();
    const p = await plan(h);
    expect((await h.gate.reject(operator, "Op", p.id, p.version)).status).toBe("rejected");
  });
});

describe("plans without a warning (SC5)", () => {
  it("approve as before, and the approval holds no override", async () => {
    const h = setup();
    const p = await plan(h);
    expect(p.warnings).toBeUndefined();
    const approved = await h.gate.approve(operator, "Op", p.id, p.version, { via: "chat" });
    expect(approved.status).toBe("approved");
    const record = await h.store.get<ApprovalRecord>("approval", approved.approvalId as string);
    expect(record?.overriddenWarnings).toBeUndefined();
  });

  it("an old plan and approval record, without the new fields, still parse", async () => {
    const h = setup();
    const p = await plan(h);
    const { backupDisks: _d, backupEstimate: _e, warnings: _w, ...old } = p;
    const json = { ...old, createdAt: old.createdAt.toISOString() };
    expect(planSchema.safeParse(json).success).toBe(true);
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    const record = (await h.store.get<ApprovalRecord>(
      "approval",
      approved.approvalId as string,
    )) as ApprovalRecord;
    const { overriddenWarnings: _o, ...oldApproval } = record;
    expect(
      approvalSchema.safeParse({ ...oldApproval, createdAt: record.createdAt.toISOString() })
        .success,
    ).toBe(true);
  });
});
