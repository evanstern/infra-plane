import type { PortError } from "@infra-plane/core";
import { hostHousekeepingContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createPveClient } from "../src/client.js";
import { createProxmoxHousekeeping, smartStateOf, wearoutUsedPct } from "../src/index.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";
import { waitForTask } from "./helpers.js";

const build = (baseUrl: string, secret = FIXTURE_TOKEN_SECRET) =>
  createProxmoxHousekeeping({
    instance: "pve",
    client: createPveClient({ baseUrl, tokenId: FIXTURE_TOKEN_ID, tokenSecret: secret }),
  });
const soon = () => new Date(Date.now() + 5000);

hostHousekeepingContract("proxmox (fixture server)", async () => {
  const fixture = await startPveFixture();
  const port = build(fixture.baseUrl);
  return {
    port,
    fixtures: {
      node: "pve-a",
      missingNode: "pve-z",
      update: { name: "openssl", security: true },
      disk: { device: "/dev/sdb", smart: "passed", wearoutPct: 85 },
      firewall: { cluster: true, node: false },
    },
    unreachable: () => build("http://127.0.0.1:1"),
    forbidden: () => build(fixture.baseUrl, "wrong-secret"),
    settle: async (p, task) =>
      (await waitForTask({ taskStatus: (t: string) => p.taskStatus(t) } as never, task)).status ===
      "ok"
        ? "ok"
        : "failed",
    cleanup: () => fixture.close(),
  };
});

describe("proxmox housekeeping mapping (spec 110 SC1)", () => {
  it("maps every update field and detects security by origin or section", async () => {
    const fixture = await startPveFixture();
    try {
      const hk = build(fixture.baseUrl);
      const res = await hk.pendingUpdates("pve-a", soon());
      expect(res.packages).toEqual([
        { name: "curl", currentVersion: "8.0.0-1", newVersion: "8.1.0-1", security: false },
        { name: "openssl", currentVersion: "3.0.1-1", newVersion: "3.0.2-1", security: true },
        { name: "pve-manager", currentVersion: null, newVersion: "9.0.5", security: false },
      ]);
      fixture.housekeeping.updates["pve-b"] = [
        { Package: "tzdata", Version: "2", Origin: "Debian", Section: "security-fixes" },
      ];
      const b = await hk.pendingUpdates("pve-b", soon());
      expect(b.packages[0]?.security).toBe(true);
    } finally {
      await fixture.close();
    }
  });

  it("names the missing right when the updates read is refused, and reads disks and firewall (spec 128)", async () => {
    const fixture = await startPveFixture();
    try {
      fixture.housekeeping.refuseUpdates.add("pve-a");
      const hk = build(fixture.baseUrl);
      const err = (await hk.pendingUpdates("pve-a", soon()).catch((e: unknown) => e)) as PortError;
      expect(err.code).toBe("Forbidden");
      expect(err.message).toBe(
        "the token lacks Sys.Modify on /nodes/pve-a, which the pending updates list needs",
      );
      expect((await hk.disks("pve-a", soon())).length).toBeGreaterThan(0);
      expect(await hk.firewall("pve-a", soon())).toMatchObject({ node: false });
    } finally {
      await fixture.close();
    }
  });

  it("does not call a failed sign-in a missing right (spec 128)", async () => {
    const fixture = await startPveFixture();
    try {
      const err = (await build(fixture.baseUrl, "wrong-secret")
        .pendingUpdates("pve-a", soon())
        .catch((e: unknown) => e)) as PortError;
      expect(err.code).toBe("Forbidden");
      expect(err.message).not.toContain("Sys.Modify");
    } finally {
      await fixture.close();
    }
  });

  it("converts wearout remaining to percent used and reads SMART from the list or the smart route", async () => {
    const fixture = await startPveFixture();
    try {
      const disks = await build(fixture.baseUrl).disks("pve-a", soon());
      const by = Object.fromEntries(disks.map((d) => [d.device, d]));
      expect(by["/dev/sda"]).toMatchObject({
        model: "Example SSD A",
        kind: "ssd",
        sizeBytes: 500_000_000_000,
        smart: "passed",
        wearoutPct: 0,
      });
      expect(by["/dev/sdb"]?.wearoutPct).toBe(85);
      expect(by["/dev/nvme0n1"]).toMatchObject({ kind: "nvme", wearoutPct: 0.5 });
      // The list says UNKNOWN; the smart route says FAILED!.
      expect(by["/dev/sdc"]).toMatchObject({ kind: "hdd", smart: "failed", wearoutPct: null });
      expect(fixture.requests).toContain("GET /nodes/pve-a/disks/smart");
    } finally {
      await fixture.close();
    }
  });

  it("reads both firewall switches", async () => {
    const fixture = await startPveFixture();
    try {
      const hk = build(fixture.baseUrl);
      expect(await hk.firewall("pve-a", soon())).toMatchObject({ cluster: true, node: false });
      expect(await hk.firewall("pve-b", soon())).toMatchObject({ cluster: true, node: true });
    } finally {
      await fixture.close();
    }
  });

  it("posts the refresh and returns the task; nothing else is written", async () => {
    const fixture = await startPveFixture();
    try {
      const hk = build(fixture.baseUrl);
      const task = await hk.refreshUpdates("pve-a");
      expect(task.startsWith("UPID:pve-a:")).toBe(true);
      expect(fixture.requests.filter((r) => r.startsWith("POST"))).toEqual([
        "POST /nodes/pve-a/apt/update",
      ]);
      expect(fixture.housekeeping.refreshed).toEqual(["pve-a"]);
      let state = await hk.taskStatus(task);
      for (let i = 0; i < 10 && state.status === "running"; i++) state = await hk.taskStatus(task);
      expect(state.status).toBe("ok");
    } finally {
      await fixture.close();
    }
  });

  it("refuses a node name that is not a host name, without a request", async () => {
    const fixture = await startPveFixture();
    try {
      const err = await build(fixture.baseUrl)
        .pendingUpdates("../x", soon())
        .catch((e: unknown) => e);
      expect((err as PortError).code).toBe("NotFound");
      expect(fixture.requests).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it("maps SMART text and wearout numbers", () => {
    expect(["PASSED", "OK", "FAILED!", "UNKNOWN", "SMART Disabled", 3].map(smartStateOf)).toEqual([
      "passed",
      "passed",
      "failed",
      "unknown",
      "unknown",
      "unknown",
    ]);
    expect([100, 0, 15, "N/A", 120, -5].map(wearoutUsedPct)).toEqual([0, 100, 85, null, 0, 100]);
  });
});
