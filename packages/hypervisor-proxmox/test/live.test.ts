// Live check against a real Proxmox host. Skipped unless all four variables are set:
//   IP_TEST_PVE_URL, IP_TEST_PVE_TOKEN_ID, IP_TEST_PVE_TOKEN_SECRET, IP_TEST_PVE_VMID
// Optional: IP_TEST_PVE_NODE (default: the node that reports the VM), IP_TEST_PVE_CA_FILE,
// IP_TEST_PVE_INSECURE_TLS=true.
// WARNING: this REBOOTS the VM IP_TEST_PVE_VMID, takes a snapshot of it and rolls back to that
// snapshot. The snapshot stays behind (the port cannot delete snapshots); remove it by hand.
// Run with: pnpm --filter @infra-plane/hypervisor-proxmox test:live
import { readFileSync } from "node:fs";
import type { HypervisorPort, TaskRef } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import { waitForTask as waitFor } from "./helpers.js";

const env = process.env;
const url = env.IP_TEST_PVE_URL;
const tokenId = env.IP_TEST_PVE_TOKEN_ID;
const tokenSecret = env.IP_TEST_PVE_TOKEN_SECRET;
const vmid = Number(env.IP_TEST_PVE_VMID);
// Each poll is an HTTP round trip to a real host, so wait by wall clock, about once a second.
// The reboot deadline must exceed the 120 s guest-shutdown timeout passed to hv.reboot.
const POLL_MS = 1000;
const REBOOT_TIMEOUT_SEC = 120;
const waitForTask = (hv: HypervisorPort, task: TaskRef, timeoutMs = 120_000) =>
  waitFor(hv, task, { timeoutMs, intervalMs: POLL_MS });
// Whole write sequence: start 120 s + reboot 180 s + snapshot 120 s + rollback 120 s + start 120 s,
// plus slack. Set explicitly because vitest's default per-test timeout is 5 s.
const WRITE_TEST_TIMEOUT_MS = 720_000;
const configured = Boolean(url && tokenId && tokenSecret && Number.isInteger(vmid) && vmid > 0);

describe.skipIf(!configured)("proxmox live host", () => {
  const hv = createProxmoxHypervisor({
    baseUrl: url ?? "http://unset.invalid",
    tokenId: tokenId ?? "",
    tokenSecret: tokenSecret ?? "",
    ...(env.IP_TEST_PVE_CA_FILE ? { ca: readFileSync(env.IP_TEST_PVE_CA_FILE, "utf8") } : {}),
    insecureTls: env.IP_TEST_PVE_INSECURE_TLS === "true",
  });

  const findRef = async () => {
    const found = (await hv.listVms()).find((v) => v.ref.vmid === vmid);
    expect(found, "IP_TEST_PVE_VMID must be a visible, non-template QEMU VM").toBeDefined();
    return found?.ref ?? { node: "", vmid };
  };

  it("reads inventory, drift fingerprint and snapshots", async () => {
    const ref = await findRef();
    expect((await hv.listNodes()).length).toBeGreaterThan(0);
    const vm = await hv.getVm(ref);
    expect(vm?.configDigest).toMatch(/^[0-9a-f]{40}$/);
    expect(vm?.disk.used).toBeNull();
    expect(await hv.getVm({ ...ref, vmid: 999999999 })).toBeNull();
    expect((await hv.listSnapshots(ref)).map((s) => s.name)).not.toContain("current");
    expect(
      (
        await hv.precheck(ref, {
          kind: "snapshot.create",
          name: "1bad",
          description: "",
          includeMemory: false,
        })
      ).ok,
    ).toBe(false);
  });

  it(
    "reboots, snapshots and rolls back the test VM",
    async () => {
      const ref = await findRef();
      const wasRunning = (await hv.getVm(ref))?.status === "running";
      if (!wasRunning) expect((await waitForTask(hv, await hv.start(ref))).status).toBe("ok");
      expect(
        (await waitForTask(hv, await hv.reboot(ref, { timeoutSec: REBOOT_TIMEOUT_SEC }), 180_000))
          .status,
      ).toBe("ok");

      const name = `ip-live-${Date.now()}`;
      const check = await hv.precheck(ref, {
        kind: "snapshot.create",
        name,
        description: "",
        includeMemory: false,
      });
      expect(check).toEqual({ ok: true });
      expect(
        (
          await waitForTask(
            hv,
            await hv.createSnapshot(ref, {
              name,
              description: "infra-plane live test",
              includeMemory: false,
            }),
          )
        ).status,
      ).toBe("ok");
      const snap = (await hv.listSnapshots(ref)).find((s) => s.name === name);
      expect(snap?.includesMemory).toBe(false);

      const task = await hv.rollback(ref, { name });
      expect((await waitForTask(hv, task)).status).toBe("ok");
      const log = await hv.taskLog(task, { fromLine: 0 });
      expect(log.lines.length).toBeGreaterThan(0);
      // Rollback with start=0 leaves the VM stopped.
      expect((await hv.getVm(ref))?.status).toBe("stopped");
      if (wasRunning) expect((await waitForTask(hv, await hv.start(ref))).status).toBe("ok");
    },
    WRITE_TEST_TIMEOUT_MS,
  );
});
