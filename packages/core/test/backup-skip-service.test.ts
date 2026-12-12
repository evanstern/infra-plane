// Spec 081 SC1 (state and command), SC2 (layering, sources, writes undone by their inverse) and
// SC7 (no device path anywhere): the skip list service.
import type { BackupSkipEntry, BackupSkipWriteResult } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type BackupSkipService,
  createBackupSkipService,
  GateError,
  markCommand,
  type VmBackupDisk,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const disk = (key: string, over: Partial<VmBackupDisk> = {}): VmBackupDisk => ({
  key,
  sizeBytes: 1000,
  included: true,
  backupOption: null,
  physical: false,
  ...over,
});

const FILE: BackupSkipEntry[] = [{ vmid: 101, disk: "scsi1", reason: "scratch disk" }];

const setup = (disks: Record<number, VmBackupDisk[] | null> = {}, file = FILE) => {
  const store = createMiniStore();
  const service = createBackupSkipService({
    store,
    clock: () => NOW,
    fileEntries: file,
    readDisks: async (vmid) => disks[vmid] ?? null,
  });
  return { store, service };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return e instanceof GateError ? e.code : "other";
  }
  return "none";
};

const shape = async (service: BackupSkipService) =>
  (await service.list()).entries.map((e) => ({
    id: e.id,
    reason: e.reason,
    reasonSource: e.reasonSource,
    origin: e.origin,
    enabled: e.enabled,
    version: e.version,
  }));

describe("layering (D2)", () => {
  it("a file entry shows the file's reason with source file", async () => {
    const { service } = setup();
    expect(await shape(service)).toEqual([
      {
        id: "101:scsi1",
        reason: "scratch disk",
        reasonSource: "file",
        origin: "file",
        enabled: true,
        version: null,
      },
    ]);
  });

  it("an app record replaces the reason and adds an entry the file lacks", async () => {
    const { service } = setup();
    await service.set(operator, 101, "scsi1", { reason: "now a cache disk" }, null);
    await service.set(operator, 102, "virtio0", { reason: "pass-through card" }, null);
    expect(await shape(service)).toMatchObject([
      { id: "101:scsi1", reason: "now a cache disk", reasonSource: "app", origin: "file" },
      { id: "102:virtio0", reason: "pass-through card", reasonSource: "app", origin: "app" },
    ]);
  });

  it("the app disables a file entry but cannot delete it", async () => {
    const { service } = setup();
    const r = await service.remove(operator, 101, "scsi1");
    expect(r.entry).toMatchObject({ enabled: false, origin: "file", reason: "scratch disk" });
    expect(await service.entriesFor(101)).toEqual([]);
    expect((await service.list()).entries).toHaveLength(1);
  });

  it("removes an app-only entry", async () => {
    const { service } = setup();
    await service.set(operator, 102, "virtio0", { reason: "card" }, null);
    const r = await service.remove(operator, 102, "virtio0");
    expect(r.entry).toBeNull();
    expect((await service.list()).entries.map((e) => e.id)).toEqual(["101:scsi1"]);
  });

  it("entriesFor lists only the enabled entries of one VM", async () => {
    const { service } = setup();
    await service.set(operator, 101, "virtio0", { reason: "other" }, null);
    expect(await service.entriesFor(101)).toEqual([
      { vmid: 101, disk: "scsi1", reason: "scratch disk" },
      { vmid: 101, disk: "virtio0", reason: "other" },
    ]);
    expect(await service.entriesFor(999)).toEqual([]);
  });
});

describe("writes and their inverse (SC2)", () => {
  /** What an inverse does: set exactly the fields the forward write returned as `previous`. */
  const undo = (service: BackupSkipService, vmid: number, disk: string, r: BackupSkipWriteResult) =>
    service.set(operator, vmid, disk, r.previous, r.version);

  it("undoing a set restores the prior list, source included", async () => {
    const { service } = setup();
    const before = await shape(service);
    const w = await service.set(operator, 101, "scsi1", { reason: "changed" }, null);
    expect(await shape(service)).not.toEqual(before);
    await undo(service, 101, "scsi1", w);
    expect(await shape(service)).toEqual(before);
  });

  it("undoing a set that added an app-only entry removes it", async () => {
    const { service } = setup();
    const before = await shape(service);
    const w = await service.set(operator, 102, "virtio0", { reason: "card" }, null);
    await undo(service, 102, "virtio0", w);
    expect(await shape(service)).toEqual(before);
  });

  it("undoing a remove of a file entry enables it again with its source unchanged", async () => {
    const { service } = setup();
    const before = await shape(service);
    const w = await service.remove(operator, 101, "scsi1");
    await undo(service, 101, "scsi1", w);
    expect(await shape(service)).toEqual(before);
  });

  it("undoing a remove keeps an app reason the entry had", async () => {
    const { service } = setup();
    await service.set(operator, 101, "scsi1", { reason: "app reason" }, null);
    const before = await shape(service);
    const w = await service.remove(operator, 101, "scsi1");
    await undo(service, 101, "scsi1", w);
    // The record's version counts every write, so it is not part of "the same list".
    expect(await shape(service)).toEqual(before.map((e) => ({ ...e, version: 3 })));
  });

  it("undoing a remove of an app-only entry puts it back", async () => {
    const { service } = setup();
    await service.set(operator, 102, "virtio0", { reason: "card" }, null);
    const before = await shape(service);
    const w = await service.remove(operator, 102, "virtio0");
    await undo(service, 102, "virtio0", w);
    expect(await shape(service)).toMatchObject(
      before.map((e) => ({ id: e.id, reason: e.reason, reasonSource: e.reasonSource })),
    );
  });

  it("a stale version is backup_skip.conflict", async () => {
    const { service } = setup();
    await service.set(operator, 102, "virtio0", { reason: "card" }, null);
    expect(await codeOf(service.set(operator, 102, "virtio0", { reason: "x" }, null))).toBe(
      "backup_skip.conflict",
    );
    expect(await codeOf(service.set(operator, 102, "virtio0", { reason: "x" }, 7))).toBe(
      "backup_skip.conflict",
    );
  });

  it("refuses an agent, a bad reason and an entry that has no reason", async () => {
    const { service } = setup();
    expect(await codeOf(service.set(agent, 102, "virtio0", { reason: "x" }, null))).toBe(
      "not-operator",
    );
    expect(await codeOf(service.set(operator, 102, "virtio0", { reason: "" }, null))).toBe(
      "backup_skip.invalid",
    );
    expect(
      await codeOf(service.set(operator, 102, "virtio0", { reason: "x".repeat(201) }, null)),
    ).toBe("backup_skip.invalid");
    expect(await codeOf(service.set(operator, 102, "virtio0", { disabled: true }, null))).toBe(
      "backup_skip.invalid",
    );
    expect(await codeOf(service.remove(operator, 555, "scsi0"))).toBe("backup_skip.not_found");
  });

  it("refuses a reason that holds a device path (SC7)", async () => {
    const { service } = setup();
    const code = await codeOf(
      service.set(operator, 102, "virtio0", { reason: "disk /dev/disk/by-id/ata-EXAMPLE" }, null),
    );
    expect(code).toBe("backup_skip.invalid");
  });
});

describe("state of each entry (D4, D5)", () => {
  it("an unmarked disk shows the command; a marked one shows none", async () => {
    const a = setup({ 101: [disk("scsi1")] });
    const [unmarked] = (await a.service.list()).entries;
    expect(unmarked).toMatchObject({ state: "unmarked", command: markCommand(101, "scsi1") });
    expect(unmarked?.command).toBe(
      `qm set 101 --scsi1 "$(qm config 101 | sed -n 's/^scsi1: //p'),backup=0"`,
    );
    const b = setup({ 101: [disk("scsi1", { backupOption: "off", included: false })] });
    expect((await b.service.list()).entries[0]).toMatchObject({ state: "marked", command: null });
  });

  it("a disk with a true backup option has no command and says to change the option", async () => {
    const { service } = setup({ 101: [disk("scsi1", { backupOption: "on" })] });
    const [e] = (await service.list()).entries;
    expect(e).toMatchObject({ state: "unmarked", command: null });
    expect(e?.note).toContain("backup option");
  });

  it("a disk the VM lacks is not-found, and an unreadable VM is unknown", async () => {
    const a = setup({ 101: [disk("scsi0")] });
    expect((await a.service.list()).entries[0]?.state).toBe("not-found");
    const b = setup({});
    expect((await b.service.list()).entries[0]?.state).toBe("unknown");
  });

  it("the list holds no device path (SC7)", async () => {
    const { service, store } = setup({ 101: [disk("scsi1", { physical: true })] });
    await service.set(operator, 102, "virtio0", { reason: "card" }, null);
    const text = JSON.stringify([
      await service.list(),
      await store.query("backup-skip", {}, { limit: 50 }),
    ]);
    expect(text).not.toContain("/dev/");
  });
});
