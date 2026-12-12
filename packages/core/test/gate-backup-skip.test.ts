// Spec 081 SC1 and SC7 at the gate: a listed disk without the mark refuses the plan with the
// reason and the command; with the mark the plan passes and shows the disk as skipped; no refusal,
// plan or audit entry holds a device path.
import { describe, expect, it } from "vitest";
import {
  type BackupSkipService,
  createBackupSkipService,
  isGateError,
  type VmBackupDisk,
} from "../src/index.js";
import { type Harness, makeHarness, opCaller } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";

const GIB = 1024 ** 3;
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const disk = (key: string, over: Partial<VmBackupDisk> = {}): VmBackupDisk => ({
  key,
  sizeBytes: 10 * GIB,
  included: true,
  backupOption: null,
  physical: false,
  ...over,
});

const setup = (disks: VmBackupDisk[]): { h: Harness; skip: BackupSkipService } => {
  const skip = createBackupSkipService({
    store: createMiniStore(),
    clock: () => new Date("2026-01-01T00:00:00Z"),
    fileEntries: [{ vmid: 101, disk: "scsi1", reason: "scratch disk" }],
  });
  const h = makeHarness({ backupDefaultStorage: "store1", backupSkip: skip });
  h.hv.caps = { ...h.hv.caps, backups: { list: true, create: true } };
  h.hv.backupDiskFacts.set(101, disks);
  return { h, skip };
};

const plan = (h: Harness) =>
  h.gate.planChange(opCaller, { action: "vm.backup", vmid: 101, params: {} });

const refusal = async (h: Harness): Promise<{ code: string; message: string } | null> => {
  try {
    await plan(h);
  } catch (e) {
    if (isGateError(e)) return { code: e.code, message: e.message };
    throw e;
  }
  return null;
};

describe("skip list at the gate (SC1)", () => {
  it("refuses a listed disk without the mark, naming the disk, the reason and the command", async () => {
    const { h } = setup([disk("scsi0"), disk("scsi1", { physical: true })]);
    const r = await refusal(h);
    expect(r?.code).toBe("precheck-failed");
    expect(r?.message).toContain("scsi1");
    expect(r?.message).toContain("scratch disk");
    expect(r?.message).toContain(
      `qm set 101 --scsi1 "$(qm config 101 | sed -n 's/^scsi1: //p'),backup=0"`,
    );
    expect(r?.message).not.toContain("/dev/");
  });

  it("with a true backup option the refusal says to change the option and shows no command", async () => {
    const { h } = setup([disk("scsi1", { backupOption: "on" })]);
    const r = await refusal(h);
    expect(r?.code).toBe("precheck-failed");
    expect(r?.message).toContain("backup option");
    expect(r?.message).not.toContain("qm set");
  });

  it("with the mark the plan passes and shows the disk as skipped with the reason", async () => {
    const { h } = setup([disk("scsi0"), disk("scsi1", { included: false, backupOption: "off" })]);
    const p = await plan(h);
    expect(p.backupDisks).toEqual({
      included: [{ key: "scsi0", sizeBytes: 10 * GIB, skipped: null }],
      skipped: [{ key: "scsi1", sizeBytes: 10 * GIB, skipped: "scratch disk" }],
    });
  });

  it("a skipped disk that is not on the list shows it is marked in Proxmox, not on the list", async () => {
    const { h } = setup([
      disk("scsi0"),
      disk("scsi1", { included: false, backupOption: "off" }),
      disk("scsi2", { included: false, backupOption: "off" }),
    ]);
    const p = await plan(h);
    expect(p.backupDisks?.skipped.map((d) => d.skipped)).toEqual([
      "scratch disk",
      "marked in Proxmox, not on the list",
    ]);
  });

  it("a listed disk the VM does not have does not refuse the plan", async () => {
    const { h } = setup([disk("scsi0")]);
    const p = await plan(h);
    expect(p.backupDisks?.included).toHaveLength(1);
  });

  it("a disabled entry does not refuse", async () => {
    const { h, skip } = setup([disk("scsi0"), disk("scsi1")]);
    await skip.remove(operator, 101, "scsi1");
    expect(await refusal(h)).toBeNull();
  });
});

describe("no device path (SC7)", () => {
  it("the stub's facts cannot carry one, and no refusal, plan or audit entry holds one", async () => {
    const { h } = setup([disk("scsi0"), disk("scsi1", { physical: true })]);
    const r = await refusal(h);
    expect(JSON.stringify(r)).not.toContain("/dev/");
    const { h: ok } = setup([
      disk("scsi0"),
      disk("scsi1", { included: false, backupOption: "off", physical: true }),
    ]);
    const p = await plan(ok);
    const audit = await ok.auditEntries();
    expect(JSON.stringify([p, audit])).not.toContain("/dev/");
  });
});
