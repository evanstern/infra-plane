// The backup skip list on the wire (spec 081, ADR-0043): disks a backup must always skip. The file
// in IP_BACKUP_SKIP_FILE is the baseline; app records of the kind `backup-skip` overlay it. An
// entry names a disk key and a reason. It never holds a device path: a path holds a serial number.
import { z } from "zod";

/** A disk key as spec 079 D4 defines it. The command shown to an operator holds it, so it is strict. */
export const BACKUP_DISK_KEY_PATTERN = /^((scsi|virtio|sata|ide)\d+|efidisk0|tpmstate0)$/;
export const backupDiskKeySchema = z
  .string()
  .regex(BACKUP_DISK_KEY_PATTERN, "must be a disk key such as scsi1, virtio0 or efidisk0");

export const BACKUP_SKIP_REASON_MAX = 200;
export const backupSkipReasonSchema = z
  .string()
  .min(1, "must not be empty")
  .max(BACKUP_SKIP_REASON_MAX, `must be at most ${BACKUP_SKIP_REASON_MAX} characters`)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  .refine((s) => !/[\u0000-\u001f]/.test(s), "must be a single line")
  // A path holds a disk's serial number, and nothing of this feature may hold one (SC7).
  .refine((s) => !s.includes("/dev/"), "must not hold a device path");

export const backupSkipVmidSchema = z.number().int().min(1);

/** The id of an entry and of its app record: `<vmid>:<disk>`. */
export const BACKUP_SKIP_ID_PATTERN = /^[1-9][0-9]*:[a-z]+[0-9]+$/;
export const backupSkipIdOf = (vmid: number, disk: string): string => `${vmid}:${disk}`;

/** One entry, as the file holds it (D1). */
export const backupSkipEntrySchema = z
  .object({ vmid: backupSkipVmidSchema, disk: backupDiskKeySchema, reason: backupSkipReasonSchema })
  .strict();
export type BackupSkipEntry = z.infer<typeof backupSkipEntrySchema>;

/** The skip file: a list of entries, each `<vmid>:<disk>` at most once. */
export const backupSkipFileSchema = z
  .array(backupSkipEntrySchema)
  .refine((list) => new Set(list.map((e) => backupSkipIdOf(e.vmid, e.disk))).size === list.length, {
    message: "each vmid and disk may appear only once",
  });

/**
 * The fields an app record holds. `reason` adds an entry or replaces the file's reason; `disabled`
 * switches a file entry off. No field at all drops the app's record (a reset).
 */
export const backupSkipFieldsSchema = z
  .object({ reason: backupSkipReasonSchema.optional(), disabled: z.boolean().optional() })
  .strict();
export type BackupSkipFields = z.infer<typeof backupSkipFieldsSchema>;

/** `PUT /api/backup-skip/:vmid/:disk`: the fields, and the version the editor saw (null = create). */
export const backupSkipPutRequestSchema = backupSkipFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type BackupSkipPutRequest = z.infer<typeof backupSkipPutRequestSchema>;

/** The body of a remove: an optional version to check. */
export const backupSkipVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type BackupSkipVersionRequest = z.infer<typeof backupSkipVersionRequestSchema>;

export const BACKUP_SKIP_SOURCES = ["file", "app"] as const;
export const backupSkipSourceSchema = z.enum(BACKUP_SKIP_SOURCES);
export type BackupSkipSource = z.infer<typeof backupSkipSourceSchema>;

/**
 * What the VM shows for a listed disk: `marked` (its `backup` option is false), `unmarked` (it
 * would refuse a backup plan), `not-found` (the VM has no such disk), `unknown` (the VM could not
 * be read, or the hypervisor cannot say).
 */
export const BACKUP_SKIP_STATES = ["marked", "unmarked", "not-found", "unknown"] as const;
export const backupSkipStateSchema = z.enum(BACKUP_SKIP_STATES);
export type BackupSkipState = z.infer<typeof backupSkipStateSchema>;

export const backupSkipViewSchema = z
  .object({
    id: z.string().regex(BACKUP_SKIP_ID_PATTERN),
    vmid: backupSkipVmidSchema,
    disk: backupDiskKeySchema,
    /** The effective reason: the app's when it sets one, else the file's. */
    reason: backupSkipReasonSchema.nullable(),
    /** Where the effective reason comes from. */
    reasonSource: backupSkipSourceSchema.nullable(),
    /** Where the entry is defined: the skip file, or only the app. */
    origin: backupSkipSourceSchema,
    /** False when the app disabled a file entry. */
    enabled: z.boolean(),
    /** The app record's version; null when the app holds no record for the entry. */
    version: z.number().int().min(1).nullable(),
    state: backupSkipStateSchema,
    /** The command that sets `backup=0` in Proxmox, or null when it is not needed or not safe. */
    command: z.string().nullable(),
    /** One sentence for the operator about the state. */
    note: z.string(),
    /** The fields the app record sets: what a reset would drop. */
    overrides: backupSkipFieldsSchema,
  })
  .strict();
export type BackupSkipView = z.infer<typeof backupSkipViewSchema>;

export const backupSkipListSchema = z
  .object({
    entries: z.array(backupSkipViewSchema),
    /** True when the skip list cannot be written (no record store). */
    readOnly: z.boolean(),
  })
  .strict();
export type BackupSkipList = z.infer<typeof backupSkipListSchema>;

/** The result of a write: the entry as it is now (null when it is gone) and what the app held before. */
export const backupSkipWriteResultSchema = z
  .object({
    id: z.string().regex(BACKUP_SKIP_ID_PATTERN),
    entry: backupSkipViewSchema.nullable(),
    /** The fields the app record held before the write; empty when it held none. Used by Undo. */
    previous: backupSkipFieldsSchema,
    /** The version of the app record after the write; null when the app holds none. */
    version: z.number().int().min(1).nullable(),
  })
  .strict();
export type BackupSkipWriteResult = z.infer<typeof backupSkipWriteResultSchema>;
