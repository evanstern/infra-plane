// Backup skip list operations (spec 081 D3, ADR-0043): backup_skip_list reads every effective entry
// with its source and its state in Proxmox, and is offered to agents. The two writes change only
// infra-plane's own `backup-skip` records (never a disk or a VM: the mark is set in Proxmox, as
// root), are `record` operations an operator confirms, and stay out of every agent set
// (OPERATOR_ONLY_OPERATIONS). Each declares a preview and an inverse; `backup_skip_set` writes the
// app's record exactly as given, so it is also the inverse of both writes. A stale version is
// `backup_skip.conflict`.
import {
  backupDiskKeySchema,
  backupSkipFieldsSchema,
  backupSkipIdOf,
  backupSkipVmidSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "backupSkip", feature: "configured" } as const;
const vmid = backupSkipVmidSchema.describe("The VM id.");
const disk = backupDiskKeySchema.describe("The disk key, for example scsi1.");
const version = z.number().int().min(1).nullable().optional();

const serviceOf = (services: OperationServices) => {
  if (!services.backupSkip) throw new GateError("unsupported", "The skip list is not available.");
  return services.backupSkip;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** The one `backup-skip` record a write would touch, read as it is now. Read-only. */
const skipPreview = async (
  { services }: OperationContext,
  a: { vmid: number; disk: string },
  summary: string,
): Promise<RecordPreview> => {
  const list = await gated(() => serviceOf(services).list());
  const id = backupSkipIdOf(a.vmid, a.disk);
  const now = list.entries.find((e) => e.id === id);
  return {
    summary,
    reasonRequired: false,
    records: [
      {
        kind: "backup-skip",
        id,
        label: `VM ${a.vmid} ${a.disk}`,
        state: now ? (now.enabled ? "listed" : "disabled") : "new",
      },
    ],
  };
};

/** The write that restores the record as it was: the result of the forward write names it. */
const undoInput = (a: { vmid: number; disk: string }, result: unknown) => {
  const r = result as { previous?: Record<string, unknown>; version?: number | null };
  return {
    vmid: a.vmid,
    disk: a.disk,
    ...(r.previous ?? {}),
    expectedVersion: r.version ?? null,
  };
};

export const backupSkipList = defineOperation({
  id: "backup_skip_list",
  description:
    "Lists the disks a VM backup must always skip: VM, disk, the reason, where each entry comes " +
    "from (the skip file or the app), whether it is enabled, and what the VM shows for it: " +
    "marked (backup=0 is set in Proxmox), unmarked (a backup plan for the VM is refused until an " +
    "administrator sets backup=0 as root), not-found or unknown. The list never holds a device path.",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await serviceOf(services).list()) })),
});

export const backupSkipSet = defineOperation({
  id: "backup_skip_set",
  description:
    "Writes the app's record for one skipped disk (a record write; the operator confirms it). " +
    "`reason` adds an entry or replaces the skip file's reason; `disabled` switches a skip-file " +
    "entry off; sending neither drops the app's record. It does not set backup=0: only root can, " +
    "in Proxmox. `expectedVersion` is the version that was read, or null to create. Undo writes " +
    "the record that was there before.",
  input: backupSkipFieldsSchema.extend({ vmid, disk, expectedVersion: version }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ vmid: a.vmid, disk: a.disk }) },
  preview: (ctx, a) =>
    skipPreview(ctx, a, `Set the skip list entry of VM ${a.vmid} disk ${a.disk}`),
  inverse: {
    operation: "backup_skip_set",
    input: (a, r) => undoInput(a, r),
  },
  run: ({ services, actor }, { vmid: v, disk: d, expectedVersion, ...fields }) =>
    gated(async () => ({
      ...(await serviceOf(services).set(actor, v, d, fields, expectedVersion)),
    })),
});

export const backupSkipRemove = defineOperation({
  id: "backup_skip_remove",
  description:
    "Takes one disk off the skip list (a record write; the operator confirms it). An entry from " +
    "the skip file is disabled, because the app cannot delete a file entry; an entry that exists " +
    "only in the app is removed. Undo writes the record that was there before.",
  input: z.object({ vmid, disk, expectedVersion: version }),
  effect: "record",
  requires: CONFIGURED,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ vmid: a.vmid, disk: a.disk }) },
  preview: (ctx, a) => skipPreview(ctx, a, `Take VM ${a.vmid} disk ${a.disk} off the skip list`),
  inverse: {
    operation: "backup_skip_set",
    input: (a, r) => undoInput(a, r),
  },
  run: ({ services, actor }, a) =>
    gated(async () => ({
      ...(await serviceOf(services).remove(actor, a.vmid, a.disk, a.expectedVersion)),
    })),
});
