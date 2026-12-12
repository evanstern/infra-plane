// Spec 081 SC1, SC2, SC7 over HTTP: /api/backup-skip lists the file baseline with sources and the
// state of each disk in the VM, writes app records (audited, a stale version is 409), a backup plan
// for a VM with an unmarked listed disk is refused with the reason and the command, and no body,
// audit entry or record holds a device path.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupSkipListSchema } from "@infra-plane/contracts";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
let cookie = "";
let csrf = "";

const call = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

const list = async () =>
  backupSkipListSchema.parse(await (await call("GET", "/api/backup-skip")).json());

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "skip-"));
  const file = join(dir, "skip.json");
  writeFileSync(file, JSON.stringify([{ vmid: 9001, disk: "scsi1", reason: "scratch disk" }]));
  const hypervisor = createFakeHypervisor();
  hypervisor.setBackupDisks(9001, [
    {
      key: "scsi0",
      sizeBytes: 10 * 1024 ** 3,
      included: true,
      backupOption: null,
      physical: false,
    },
    { key: "scsi1", sizeBytes: 1024 ** 4, included: true, backupOption: null, physical: true },
  ]);
  h = await startHarness({ hypervisor, configEnv: { IP_BACKUP_SKIP_FILE: file } });
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(() => h.close());

describe("/api/backup-skip", () => {
  it("lists the file entry with its source and the state in the VM, with the command", async () => {
    const l = await list();
    expect(l.readOnly).toBe(false);
    expect(l.entries).toHaveLength(1);
    expect(l.entries[0]).toMatchObject({
      id: "9001:scsi1",
      reason: "scratch disk",
      reasonSource: "file",
      origin: "file",
      enabled: true,
      state: "unmarked",
      command: `qm set 9001 --scsi1 "$(qm config 9001 | sed -n 's/^scsi1: //p'),backup=0"`,
    });
  });

  it("SC1: a backup plan is refused with the reason and the command until the mark is set", async () => {
    const res = await call("POST", "/api/plans", { action: "vm.backup", vmid: 9001 });
    expect(res.status).toBe(422);
    const text = JSON.stringify(await res.json());
    expect(text).toContain("scratch disk");
    expect(text).toContain("backup=0");
    expect(text).not.toContain("/dev/");
    h.hypervisor.setBackupDisks(9001, [
      {
        key: "scsi0",
        sizeBytes: 10 * 1024 ** 3,
        included: true,
        backupOption: null,
        physical: false,
      },
      { key: "scsi1", sizeBytes: 1024 ** 4, included: false, backupOption: "off", physical: true },
    ]);
    const ok = await call("POST", "/api/plans", { action: "vm.backup", vmid: 9001 });
    expect(ok.status).toBe(201);
    const plan = (await ok.json()) as {
      backupDisks: { included: { key: string }[]; skipped: { key: string; skipped: string }[] };
    };
    expect(plan.backupDisks.included.map((d) => d.key)).toEqual(["scsi0"]);
    expect(plan.backupDisks.skipped).toMatchObject([{ key: "scsi1", skipped: "scratch disk" }]);
  });

  it("SC2: puts an app reason and an app-only entry; a stale version is 409", async () => {
    const put = await call("PUT", "/api/backup-skip/9001/scsi1", {
      expectedVersion: null,
      reason: "now a cache",
    });
    expect(put.status).toBe(200);
    const added = await call("PUT", "/api/backup-skip/9002/virtio0", {
      expectedVersion: null,
      reason: "pass-through card",
    });
    expect(added.status).toBe(200);
    const l = await list();
    expect(l.entries.map((e) => [e.id, e.reasonSource, e.origin])).toEqual([
      ["9001:scsi1", "app", "file"],
      ["9002:virtio0", "app", "app"],
    ]);
    const stale = await call("PUT", "/api/backup-skip/9001/scsi1", {
      expectedVersion: 9,
      reason: "x",
    });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
      "backup_skip.conflict",
    );
  });

  it("SC2: remove disables a file entry and drops an app-only entry", async () => {
    expect((await call("DELETE", "/api/backup-skip/9001/scsi1", {})).status).toBe(200);
    expect((await call("DELETE", "/api/backup-skip/9002/virtio0", {})).status).toBe(200);
    const l = await list();
    expect(l.entries).toHaveLength(1);
    expect(l.entries[0]).toMatchObject({ id: "9001:scsi1", enabled: false });
    expect((await call("DELETE", "/api/backup-skip/9555/scsi0", {})).status).toBe(404);
  });

  it("rejects a bad disk key and a bad reason, and audits every write", async () => {
    expect(
      (
        await call("PUT", "/api/backup-skip/9001/%2Fdev%2Fsda", {
          expectedVersion: null,
          reason: "x",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("PUT", "/api/backup-skip/9003/scsi0", {
          expectedVersion: null,
          reason: "disk /dev/disk/by-id/ata-EXAMPLE",
        })
      ).status,
    ).toBe(400);
    const tools = (await h.audits()).map((e) => e.tool);
    expect(tools).toContain("backup_skip.set");
    expect(tools).toContain("backup_skip.remove");
    expect(tools).toContain("backup_skip.list");
  });

  it("SC7: no audit entry or stored record holds a device path", async () => {
    const audits = JSON.stringify(await h.audits());
    const records = JSON.stringify(await h.store.query("backup-skip", {}, { limit: 100 }));
    expect(audits).not.toContain("/dev/");
    expect(records).not.toContain("/dev/");
  });
});
