// The backup skip list (spec 081 D1 to D3, ADR-0043): disks a backup must always skip. The file in
// IP_BACKUP_SKIP_FILE is the baseline and nothing in the app deletes a file entry. App records of
// the kind `backup-skip`, with the id `<vmid>:<disk>`, add an entry or replace its reason, and the
// app can disable a file entry. Each effective entry shows its source. The service reads and
// writes records only: it never sets the `backup=0` mark, which only root can set in Proxmox.
import {
  type BackupSkipEntry,
  type BackupSkipFields,
  type BackupSkipList,
  type BackupSkipSource,
  type BackupSkipView,
  type BackupSkipWriteResult,
  backupSkipFieldsSchema,
  backupSkipIdOf,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { VmBackupDisk } from "../../ports/hypervisor.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import { diskStatus, type SkipEntry } from "./skip-check.js";

/** The stored form of an app override. `removed` marks a drop (the store cannot delete). */
export interface BackupSkipRecord extends StoredRecord {
  readonly vmid: number;
  readonly disk: string;
  readonly fields: BackupSkipFields;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

/** Reads a VM's disks for the settings view; null when the VM or its disks cannot be read. */
export type SkipDiskReader = (vmid: number) => Promise<readonly VmBackupDisk[] | null>;

export interface BackupSkipService {
  list(): Promise<BackupSkipList>;
  /** The enabled entries of one VM, with no hypervisor read. The gate's check uses this. */
  entriesFor(vmid: number): Promise<readonly SkipEntry[]>;
  /**
   * Operator only. Writes the app record exactly as given: a reason adds an entry or replaces the
   * file's, `disabled` switches a file entry off, and no field drops the record. `expectedVersion`
   * null creates, a number must match the live version, undefined skips the check.
   */
  set(
    actor: Actor,
    vmid: number,
    disk: string,
    fields: BackupSkipFields,
    expectedVersion?: number | null,
  ): Promise<BackupSkipWriteResult>;
  /** Operator only. Disables a file entry, or removes an app-only entry. */
  remove(
    actor: Actor,
    vmid: number,
    disk: string,
    expectedVersion?: number | null,
  ): Promise<BackupSkipWriteResult>;
}

export interface BackupSkipServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The skip file's entries (the baseline); empty when no file is set. */
  readonly fileEntries?: readonly BackupSkipEntry[];
  /** Reads a VM's disks for the state of each entry. Absent: every state reads `unknown`. */
  readonly readDisks?: SkipDiskReader;
}

const PAGE = 100;
const present = (f: BackupSkipFields): boolean => Object.keys(f).length > 0;

const conflict = (): GateError =>
  new GateError("backup_skip.conflict", "The skip list changed; reload and try again.");
const invalid = (why: string): GateError =>
  new GateError("backup_skip.invalid", `invalid skip list entry: ${why}`);

interface Merged {
  readonly vmid: number;
  readonly disk: string;
  readonly origin: BackupSkipSource;
  readonly reason: string | null;
  readonly reasonSource: BackupSkipSource | null;
  readonly enabled: boolean;
  readonly version: number | null;
  readonly overrides: BackupSkipFields;
}

/** Merges one entry (D2). Null when neither the file nor a live record names a reason. */
export const mergeSkip = (
  vmid: number,
  disk: string,
  file: BackupSkipEntry | undefined,
  record: BackupSkipRecord | undefined,
): Merged | null => {
  const live = record && !record.removed ? record : undefined;
  const app: BackupSkipFields = live?.fields ?? {};
  if (file === undefined && app.reason === undefined) return null;
  const reason = app.reason ?? file?.reason ?? null;
  return {
    vmid,
    disk,
    origin: file ? "file" : "app",
    reason,
    reasonSource: app.reason !== undefined ? "app" : file ? "file" : null,
    enabled: app.disabled !== true,
    version: live ? live.version : null,
    overrides: app,
  };
};

export const createBackupSkipService = (opts: BackupSkipServiceOptions): BackupSkipService => {
  const files = new Map(
    (opts.fileEntries ?? []).map((e) => [backupSkipIdOf(e.vmid, e.disk), e] as const),
  );

  const loadRecords = async (): Promise<Map<string, BackupSkipRecord>> => {
    const out = new Map<string, BackupSkipRecord>();
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await opts.store.query<BackupSkipRecord>(
        "backup-skip",
        {},
        { limit: PAGE, ...(cursor ? { cursor } : {}) },
      );
      for (const r of res.items) out.set(backupSkipIdOf(r.vmid, r.disk), r);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const mergedAll = async (): Promise<Merged[]> => {
    const records = await loadRecords();
    const ids = new Set([...files.keys(), ...records.keys()]);
    const out: Merged[] = [];
    for (const id of ids) {
      const f = files.get(id);
      const r = records.get(id);
      const vmid = f?.vmid ?? r?.vmid;
      const disk = f?.disk ?? r?.disk;
      if (vmid === undefined || disk === undefined) continue;
      const m = mergeSkip(vmid, disk, f, r);
      if (m) out.push(m);
    }
    return out.sort((a, b) => a.vmid - b.vmid || a.disk.localeCompare(b.disk));
  };

  const viewOf = (m: Merged, disks: readonly VmBackupDisk[] | null): BackupSkipView => {
    const status = diskStatus(m.vmid, m.disk, disks);
    return {
      id: backupSkipIdOf(m.vmid, m.disk),
      vmid: m.vmid,
      disk: m.disk,
      reason: m.reason,
      reasonSource: m.reasonSource,
      origin: m.origin,
      enabled: m.enabled,
      version: m.version,
      state: status.state,
      command: m.enabled ? status.command : null,
      note: status.note,
      overrides: m.overrides,
    };
  };

  const viewOne = async (vmid: number, disk: string): Promise<BackupSkipView | null> => {
    const id = backupSkipIdOf(vmid, disk);
    const record = await opts.store.get<BackupSkipRecord>("backup-skip", id);
    const merged = mergeSkip(vmid, disk, files.get(id), record ?? undefined);
    if (!merged) return null;
    return viewOf(merged, await readDisksOf(vmid));
  };

  const readDisksOf = async (vmid: number): Promise<readonly VmBackupDisk[] | null> => {
    if (!opts.readDisks) return null;
    try {
      return await opts.readDisks(vmid);
    } catch {
      return null;
    }
  };

  const guard = (actor: Actor): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can change the skip list");
    }
  };

  /** Writes the fields of an entry (a tombstone when none are left). */
  const write = async (
    actor: Actor,
    vmid: number,
    disk: string,
    fields: BackupSkipFields,
    expectedVersion: number | null | undefined,
  ): Promise<BackupSkipWriteResult> => {
    const id = backupSkipIdOf(vmid, disk);
    const existing = (await opts.store.get<BackupSkipRecord>("backup-skip", id)) ?? undefined;
    const live = existing && !existing.removed ? existing : undefined;
    if (expectedVersion !== undefined && (live?.version ?? null) !== expectedVersion) {
      throw conflict();
    }
    const previous = live?.fields ?? {};
    const removed = !present(fields);
    if (!(removed && !existing)) {
      const now = opts.clock();
      const next: BackupSkipRecord = {
        id,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? now,
        vmid,
        disk,
        fields,
        removed,
        updatedAt: now.toISOString(),
        updatedBy: actorKeyOf(actor),
      };
      try {
        if (existing) await opts.store.compareAndSet("backup-skip", id, existing.version, next);
        else await opts.store.put("backup-skip", next);
      } catch (err) {
        if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) throw conflict();
        throw err;
      }
    }
    const after = await viewOne(vmid, disk);
    return { id, entry: after, previous, version: after?.version ?? null };
  };

  return {
    async list() {
      const all = await mergedAll();
      const disks = new Map<number, readonly VmBackupDisk[] | null>();
      for (const m of all) {
        if (!disks.has(m.vmid)) disks.set(m.vmid, await readDisksOf(m.vmid));
      }
      return { entries: all.map((m) => viewOf(m, disks.get(m.vmid) ?? null)), readOnly: false };
    },

    async entriesFor(vmid) {
      return (await mergedAll())
        .filter((m) => m.vmid === vmid && m.enabled && m.reason !== null)
        .map((m) => ({ vmid: m.vmid, disk: m.disk, reason: m.reason as string }));
    },

    async set(actor, vmid, disk, fields, expectedVersion) {
      guard(actor);
      const parsed = backupSkipFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid(
          [
            ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
          ].join(", "),
        );
      }
      // `disabled: false` is the same as no field: the entry is on.
      const clean: BackupSkipFields = Object.fromEntries(
        Object.entries(parsed.data).filter(
          ([k, v]) => v !== undefined && !(k === "disabled" && v === false),
        ),
      );
      const file = files.get(backupSkipIdOf(vmid, disk));
      if (present(clean) && file === undefined) {
        if (clean.reason === undefined) {
          throw invalid("an entry that is not in the file needs a reason");
        }
        if (clean.disabled !== undefined) {
          throw invalid("only an entry from the skip file can be disabled");
        }
      }
      return write(actor, vmid, disk, clean, expectedVersion);
    },

    async remove(actor, vmid, disk, expectedVersion) {
      guard(actor);
      const id = backupSkipIdOf(vmid, disk);
      const record = await opts.store.get<BackupSkipRecord>("backup-skip", id);
      const live = record && !record.removed ? record : undefined;
      const file = files.get(id);
      if (mergeSkip(vmid, disk, file, live) === null) {
        throw new GateError("backup_skip.not_found", "That disk is not on the skip list.");
      }
      const next: BackupSkipFields = file ? { ...(live?.fields ?? {}), disabled: true } : {};
      return write(actor, vmid, disk, next, expectedVersion);
    },
  };
};
