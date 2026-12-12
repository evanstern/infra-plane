// The backup skip list (spec 081, ADR-0043). Operator session only; mounted under /api, so every
// write also passes the CSRF check. Every call writes one audit entry through `audited`; the audit
// arguments name the VM, the disk and the version, never a reason's text beyond what the operator
// typed, and there is no device path anywhere in this feature.
//
// GET    /api/backup-skip               → BackupSkipList          (backup_skip.list)
// PUT    /api/backup-skip/:vmid/:disk   → BackupSkipWriteResult   (backup_skip.set), body: `reason`,
//                                         `disabled` and `expectedVersion` (null creates)
// DELETE /api/backup-skip/:vmid/:disk   → BackupSkipWriteResult   (backup_skip.remove)
//
// A stale version is 409 `backup_skip.conflict`. The mark itself is set in Proxmox, as root.
import {
  BACKUP_DISK_KEY_PATTERN,
  backupDiskKeySchema,
  backupSkipPutRequestSchema,
  backupSkipVersionRequestSchema,
  backupSkipVmidSchema,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

/** A path parameter as the audit entry shows it: a bad disk key is never echoed (SC7). */
const safeDisk = (raw: string): string => (BACKUP_DISK_KEY_PATTERN.test(raw) ? raw : "(invalid)");

const vmidOf = (raw: string): number => parseInput(backupSkipVmidSchema, Number(raw));
const diskOf = (raw: string): string => parseInput(backupDiskKeySchema, raw);

export const backupSkipRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").backupSkip;
    if (!s) throw new GateError("unsupported", "The skip list is not available.");
    return s;
  };

  r.get("/", (c) =>
    audited(c, "backup_skip.list", {}, async () => c.json(await serviceOf(c).list())),
  );

  r.put("/:vmid/:disk", async (c) => {
    const rawVm = c.req.param("vmid");
    const rawDisk = c.req.param("disk");
    const body = await readBody(c);
    const args = {
      vmid: rawVm,
      disk: safeDisk(rawDisk),
      expectedVersion: asRecord(body).expectedVersion,
    };
    return audited(
      c,
      "backup_skip.set",
      { target: { vmid: rawVm, disk: safeDisk(rawDisk) }, args },
      async (actor) => {
        const vmid = vmidOf(rawVm);
        const disk = diskOf(rawDisk);
        const { expectedVersion, ...fields } = parseInput(backupSkipPutRequestSchema, body);
        return c.json(await serviceOf(c).set(actor, vmid, disk, fields, expectedVersion));
      },
    );
  });

  r.delete("/:vmid/:disk", async (c) => {
    const rawVm = c.req.param("vmid");
    const rawDisk = c.req.param("disk");
    const body = await readBody(c);
    const args = {
      vmid: rawVm,
      disk: safeDisk(rawDisk),
      expectedVersion: asRecord(body).expectedVersion,
    };
    return audited(
      c,
      "backup_skip.remove",
      { target: { vmid: rawVm, disk: safeDisk(rawDisk) }, args },
      async (actor) => {
        const vmid = vmidOf(rawVm);
        const disk = diskOf(rawDisk);
        const { expectedVersion } = parseInput(backupSkipVersionRequestSchema, body);
        return c.json(await serviceOf(c).remove(actor, vmid, disk, expectedVersion));
      },
    );
  });

  return r;
};
