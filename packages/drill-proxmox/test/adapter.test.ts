import { createHash } from "node:crypto";
import { DRILL_MARKER_TAG, isPortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createProxmoxDrillTarget, type ProxmoxDrillTargetOptions } from "../src/index.js";
import { BACKUP_VOLID, createFakePve, NODE, ordinaryVm, sequence } from "./fixtures/fake-pve.js";

const RANGE = { from: 9900, to: 9902 };
const BACKUP = {
  kind: "hypervisor-vm" as const,
  id: BACKUP_VOLID,
  vmid: 9001,
  node: NODE,
  storage: "backups",
};
const later = () => new Date(Date.now() + 60_000);

const make = (fx = createFakePve(), over: Partial<ProxmoxDrillTargetOptions> = {}) => ({
  fx,
  port: createProxmoxDrillTarget({
    client: fx,
    node: NODE,
    storage: "scratch",
    range: RANGE,
    pollMs: 1,
    sleep: async () => {},
    ...over,
  }),
});
const forbidden = (e: unknown) => isPortError(e, "Forbidden");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("proxmox drill: the request sequence", () => {
  it("restores, isolates, marks, starts, probes, stops and destroys, in that order", async () => {
    const { fx, port } = make();
    const t = await port.prepare(BACKUP, { planId: "plan-7" });
    await port.start(t);
    await port.probe(
      t,
      [{ kind: "boot" }, { kind: "agent" }, { kind: "file", path: "/etc/app/app.conf" }],
      later(),
    );
    await port.teardown(t);
    const base = `/nodes/${NODE}/qemu/9900`;
    expect(sequence(fx.calls).filter((l) => !l.includes("/tasks/"))).toEqual([
      "GET /cluster/resources",
      `POST /nodes/${NODE}/qemu`,
      `GET ${base}/config`,
      `POST ${base}/config`,
      `POST ${base}/config`,
      `GET ${base}/config`,
      `POST ${base}/status/start`,
      `GET ${base}/status/current`,
      `POST ${base}/agent/ping`,
      `GET ${base}/agent/file-read`,
      `GET ${base}/config`,
      `GET ${base}/status/current`,
      `POST ${base}/status/stop`,
      `DELETE ${base}`,
    ]);
  });

  it("restores to the first free id in the range, with fresh MACs and no start", async () => {
    const { fx, port } = make(createFakePve([ordinaryVm(9900)]));
    const t = await port.prepare(BACKUP, { planId: "p" });
    expect(t).toEqual({ id: "9901", label: "drill-9901" });
    const restore = fx.calls.find((c) => c.method === "POST" && c.path === `/nodes/${NODE}/qemu`);
    expect(restore?.params).toEqual({
      vmid: 9901,
      archive: BACKUP_VOLID,
      storage: "scratch",
      unique: 1,
      start: 0,
    });
    expect(fx.vms.get(9901)?.status).toBe("stopped");
    expect(fx.vms.get(9901)?.config.net0).toContain("BB:00");
  });

  it("sets link_down=1 on every network device and keeps their other options", async () => {
    const { fx, port } = make();
    await port.prepare(BACKUP, { planId: "p" });
    const cfg = fx.vms.get(9900)?.config ?? {};
    expect(cfg.net0).toMatch(/,bridge=vmbr0,firewall=1,link_down=1$/);
    expect(cfg.net1).toMatch(/,bridge=vmbr1,link_down=1$/);
    expect(cfg.scsi0).toBe("local-lvm:vm-disk-0,size=8G");
  });

  it("replaces an existing link_down=0 instead of adding a second one", async () => {
    const fx = createFakePve();
    fx.restoredConfig = { net0: "virtio=AA:00:00:00:00:01,bridge=vmbr0,link_down=0" };
    const { port } = make(fx);
    await port.prepare(BACKUP, { planId: "p" });
    expect(fx.vms.get(9900)?.config.net0).toMatch(/bridge=vmbr0,link_down=1$/);
  });

  it("writes the marker: the tag (kept beside existing tags) and a description naming the plan", async () => {
    const { fx, port } = make();
    await port.prepare(BACKUP, { planId: "plan-7" });
    const cfg = fx.vms.get(9900)?.config ?? {};
    expect(cfg.tags).toBe(`prod;${DRILL_MARKER_TAG}`);
    expect(cfg.description).toContain("plan-7");
  });

  it("destroys with purge and disks", async () => {
    const { fx, port } = make();
    const t = await port.prepare(BACKUP, { planId: "p" });
    await port.teardown(t);
    const del = fx.calls.find((c) => c.method === "DELETE");
    expect(del?.params).toEqual({ purge: 1, "destroy-unreferenced-disks": 1 });
    expect(fx.vms.size).toBe(0);
  });

  it("stops hard before destroying a running VM, and skips the stop for a stopped one", async () => {
    const { fx, port } = make();
    const t = await port.prepare(BACKUP, { planId: "p" });
    await port.teardown(t);
    expect(sequence(fx.calls).some((l) => l.endsWith("/status/stop"))).toBe(false);
    const t2 = await port.prepare(BACKUP, { planId: "p" });
    await port.start(t2);
    await port.teardown(t2);
    expect(sequence(fx.calls).filter((l) => l.endsWith("/status/stop"))).toHaveLength(1);
  });
});

describe("proxmox drill: probe", () => {
  const setup = async (over: (fx: ReturnType<typeof createFakePve>) => void = () => {}) => {
    const fx = createFakePve();
    over(fx);
    const { port } = make(fx);
    const t = await port.prepare(BACKUP, { planId: "p" });
    await port.start(t);
    return { fx, port, t };
  };

  it("passes boot, agent and file checks, with and without a checksum", async () => {
    const { port, t } = await setup();
    const res = await port.probe(
      t,
      [
        { kind: "boot" },
        { kind: "agent" },
        { kind: "file", path: "/etc/app/app.conf" },
        { kind: "file", path: "/etc/app/app.conf", sha256: sha("demo content").toUpperCase() },
      ],
      later(),
    );
    expect(res.map((r) => r.status)).toEqual(["passed", "passed", "passed", "passed"]);
  });

  it("fails a missing file and a wrong checksum, naming the path and no content", async () => {
    const { port, t } = await setup();
    const res = await port.probe(
      t,
      [
        { kind: "file", path: "/missing" },
        { kind: "file", path: "/etc/app/app.conf", sha256: sha("other") },
      ],
      later(),
    );
    expect(res.map((r) => r.status)).toEqual(["failed", "failed"]);
    expect(res[0]?.detail).toContain("/missing");
    expect(res[1]?.detail).not.toContain("demo content");
  });

  it("fails the agent check and marks file checks not-run when the agent never answers", async () => {
    const { port, t } = await setup((fx) => {
      fx.restoredAgent = false;
    });
    const res = await port.probe(
      t,
      [{ kind: "boot" }, { kind: "agent" }, { kind: "file", path: "/etc/app/app.conf" }],
      new Date(Date.now() + 20),
    );
    expect(res.map((r) => r.status)).toEqual(["passed", "failed", "not-run"]);
  });

  it("waits for the boot to show as running, polling the status", async () => {
    const { fx, port, t } = await setup((f) => {
      f.bootPolls = 3;
    });
    const res = await port.probe(t, [{ kind: "boot" }], later());
    expect(res[0]?.status).toBe("passed");
    expect(
      fx.calls.filter((c) => c.path.endsWith("/status/current")).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it("fails boot, then agent and files are not-run, when the VM does not come up", async () => {
    const { port, t } = await setup((f) => {
      f.bootPolls = 1_000_000;
    });
    const res = await port.probe(
      t,
      [{ kind: "boot" }, { kind: "agent" }, { kind: "file", path: "/x" }],
      new Date(Date.now() + 20),
    );
    expect(res.map((r) => r.status)).toEqual(["failed", "not-run", "not-run"]);
  });
});

describe("proxmox drill: refusals", () => {
  it("refuses ids outside the range for every operation, with no request sent", async () => {
    const { fx, port } = make(createFakePve([ordinaryVm(100), ordinaryVm(9903)]));
    for (const id of ["100", "9903", "9899", "abc", "9900.5", ""]) {
      const t = { id, label: "x" };
      await expect(port.start(t)).rejects.toSatisfy(forbidden);
      await expect(port.probe(t, [{ kind: "boot" }], later())).rejects.toSatisfy(forbidden);
      await expect(port.teardown(t)).rejects.toSatisfy(forbidden);
    }
    expect(fx.calls).toEqual([]);
  });

  it("refuses to tear down or start an in-range VM without the marker, and changes nothing", async () => {
    const { fx, port } = make(createFakePve([ordinaryVm(9901)]));
    const t = { id: "9901", label: "x" };
    await expect(port.teardown(t)).rejects.toSatisfy(forbidden);
    await expect(port.start(t)).rejects.toSatisfy(forbidden);
    expect(fx.calls.some((c) => c.method !== "GET")).toBe(false);
    expect(fx.vms.has(9901)).toBe(true);
  });

  it("refuses to start a VM whose network link is up", async () => {
    const { fx, port } = make();
    const t = await port.prepare(BACKUP, { planId: "p" });
    const vm = fx.vms.get(9900);
    if (vm) vm.config.net1 = "virtio=BB:00:00:00:00:09,bridge=vmbr1";
    await expect(port.start(t)).rejects.toSatisfy(forbidden);
    expect(fx.vms.get(9900)?.status).toBe("stopped");
  });

  it("treats a teardown of a VM that is already gone as done", async () => {
    const { port } = make();
    await expect(port.teardown({ id: "9900", label: "x" })).resolves.toBeUndefined();
  });

  it("reports a full pool as Conflict before sending a restore", async () => {
    const { fx, port } = make(
      createFakePve([ordinaryVm(9900), ordinaryVm(9901), ordinaryVm(9902)]),
    );
    await expect(port.prepare(BACKUP, { planId: "p" })).rejects.toSatisfy((e: unknown) =>
      isPortError(e, "Conflict"),
    );
    expect(fx.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("removes the half-made VM when the restore task fails, and when the marker write fails", async () => {
    const failing = createFakePve();
    failing.restoreExit = "unable to restore";
    const a = make(failing);
    await expect(a.port.prepare(BACKUP, { planId: "p" })).rejects.toSatisfy((e: unknown) =>
      isPortError(e, "Invalid"),
    );
    expect(failing.vms.size).toBe(0);

    const fx = createFakePve();
    const post = fx.post.bind(fx);
    let configWrites = 0;
    fx.post = async (path, form) => {
      if (path.endsWith("/config") && ++configWrites === 2) throw new Error("boom");
      return post(path, form);
    };
    const b = make(fx);
    await expect(b.port.prepare(BACKUP, { planId: "p" })).rejects.toThrow("boom");
    expect(fx.vms.size).toBe(0);
  });

  it("refuses a source kind it cannot restore", async () => {
    const { port } = make();
    await expect(
      port.prepare({ ...BACKUP, kind: "archive" as never }, { planId: "p" }),
    ).rejects.toSatisfy((e: unknown) => isPortError(e, "Invalid"));
  });

  it("rejects an invalid range at construction", () => {
    expect(() => make(createFakePve(), { range: { from: 9910, to: 9900 } })).toThrow();
  });
});

describe("proxmox drill: leftovers and pool conflicts", () => {
  it("lists only marked VMs in the range", async () => {
    const { port } = make(createFakePve([ordinaryVm(9902), ordinaryVm(100)]));
    const t = await port.prepare(BACKUP, { planId: "p" });
    expect(await port.listLeftovers()).toEqual([t]);
  });

  it("reports unmarked VMs in the range as pool conflicts", async () => {
    const { port } = make(createFakePve([ordinaryVm(9902), ordinaryVm(100)]));
    await port.prepare(BACKUP, { planId: "p" });
    expect(await port.findPoolConflicts()).toEqual([9902]);
  });
});

describe("proxmox drill: capacity", () => {
  it("counts a VM of someone else in the range as a used id", async () => {
    const { port } = make(createFakePve([ordinaryVm(9900), ordinaryVm(9901)]));
    expect(await port.hasFreeId()).toBe(true);
    await port.prepare(BACKUP, { planId: "p" });
    expect(await port.hasFreeId()).toBe(false);
  });

  it("changes nothing when asked", async () => {
    const { fx, port } = make();
    await port.hasFreeId();
    expect(fx.calls.every((c) => c.method === "GET")).toBe(true);
  });
});

describe("proxmox drill: pool, memory, passthrough and restore time (spec 080)", () => {
  const restoreCall = (fx: ReturnType<typeof createFakePve>) =>
    fx.calls.find((c) => c.method === "POST" && c.path === `/nodes/${NODE}/qemu`);

  it("SC1: sends the pool on the restore call, and nothing without one", async () => {
    const a = make(createFakePve(), { pool: "drills" });
    await a.port.prepare(BACKUP, { planId: "p" });
    expect(restoreCall(a.fx)?.params).toMatchObject({ pool: "drills" });
    const b = make();
    await b.port.prepare(BACKUP, { planId: "p" });
    expect(restoreCall(b.fx)?.params).not.toHaveProperty("pool");
  });

  it("refuses a pool name that is not valid", () => {
    expect(() => make(createFakePve(), { pool: "bad pool" })).toThrow();
  });

  it("SC2: two drills in a row pass with rights on the pool only", async () => {
    const fx = createFakePve();
    fx.grants = { "/pool/drills": ["VM.Allocate", "VM.PowerMgmt"] };
    const { port } = make(fx, { pool: "drills" });
    for (let i = 0; i < 2; i++) {
      const t = await port.prepare(BACKUP, { planId: `p${i}` });
      await port.start(t);
      await port.teardown(t);
    }
    expect(fx.vms.size).toBe(0);
    expect(fx.grants["/pool/drills"]).toHaveLength(2);
  });

  it("SC2: a right on the VM's own path serves one drill only", async () => {
    const fx = createFakePve();
    fx.grants = { "/vms/9900": ["VM.Allocate"] };
    const { port } = make(fx);
    const t = await port.prepare(BACKUP, { planId: "p0" });
    await port.teardown(t);
    await expect(port.prepare(BACKUP, { planId: "p1" })).rejects.toSatisfy(forbidden);
  });

  it("SC3: cuts a bigger VM to the limit and turns the balloon off, after the marker", async () => {
    const fx = createFakePve();
    fx.restoredConfig = { ...fx.restoredConfig, memory: "32768", balloon: "2048" };
    const { port } = make(fx, { memoryMib: 4096 });
    await port.prepare(BACKUP, { planId: "p" });
    expect(fx.vms.get(9900)?.config.memory).toBe("4096");
    expect(fx.vms.get(9900)?.config.balloon).toBe("0");
    const writes = fx.calls.filter((c) => c.method === "POST" && c.path.endsWith("/config"));
    expect(writes.at(-1)?.params).toEqual({ memory: 4096, balloon: 0 });
  });

  it("waits for the config tasks, so the memory is applied before any start", async () => {
    const fx = createFakePve();
    fx.restoredConfig = { ...fx.restoredConfig, memory: "32768" };
    fx.configPolls = 3;
    const { port } = make(fx, { memoryMib: 4096 });
    const t = await port.prepare(BACKUP, { planId: "p" });
    expect(fx.vms.get(9900)?.config.memory).toBe("4096");
    expect(fx.vms.get(9900)?.config.net0).toMatch(/link_down=1$/);
    expect(fx.vms.get(9900)?.config.tags).toContain(DRILL_MARKER_TAG);
    await expect(port.start(t)).resolves.toBeUndefined();
  });

  it("removes the VM when a config task fails", async () => {
    const fx = createFakePve();
    fx.configPolls = 1;
    fx.configExit = "config failed";
    const { port } = make(fx);
    await expect(port.prepare(BACKUP, { planId: "p" })).rejects.toSatisfy((e: unknown) =>
      isPortError(e, "Invalid"),
    );
    expect(fx.vms.size).toBe(0);
  });

  it("start refuses a VM above the memory limit", async () => {
    const fx = createFakePve();
    fx.restoredConfig = { ...fx.restoredConfig, memory: "2048" };
    const { port } = make(fx, { memoryMib: 4096 });
    const t = await port.prepare(BACKUP, { planId: "p" });
    const vm = fx.vms.get(9900);
    if (vm) vm.config.memory = "8192";
    await expect(port.start(t)).rejects.toSatisfy(forbidden);
    expect(fx.vms.get(9900)?.status).toBe("stopped");
  });

  it("SC3: leaves a VM at or under the limit alone, and reads current=<n>", async () => {
    for (const memory of ["2048", "4096", "current=1024"]) {
      const fx = createFakePve();
      fx.restoredConfig = { ...fx.restoredConfig, memory };
      const { port } = make(fx, { memoryMib: 4096 });
      await port.prepare(BACKUP, { planId: "p" });
      expect(fx.vms.get(9900)?.config.memory).toBe(memory);
      expect(fx.vms.get(9900)?.config).not.toHaveProperty("balloon");
    }
    const big = createFakePve();
    big.restoredConfig = { ...big.restoredConfig, memory: "current=8192" };
    await make(big, { memoryMib: 4096 }).port.prepare(BACKUP, { planId: "p" });
    expect(big.vms.get(9900)?.config.memory).toBe("4096");
  });

  it("treats an absent memory as 512, and changes nothing without a limit", async () => {
    const a = createFakePve();
    await make(a, { memoryMib: 512 }).port.prepare(BACKUP, { planId: "p" });
    expect(a.vms.get(9900)?.config).not.toHaveProperty("balloon");
    const fx = createFakePve();
    fx.restoredConfig = { ...fx.restoredConfig, memory: "65536" };
    await make(fx).port.prepare(BACKUP, { planId: "p" });
    expect(fx.vms.get(9900)?.config.memory).toBe("65536");
  });

  it("SC4: removes a restored VM with hostpci, without starting it, naming keys not values", async () => {
    const fx = createFakePve();
    fx.restoredConfig = {
      ...fx.restoredConfig,
      hostpci0: "0000:01:00.0,pcie=1",
      usb0: "host=1234:5678",
      usb1: "spice",
    };
    const { port } = make(fx);
    const err = await port.prepare(BACKUP, { planId: "p" }).catch((e: unknown) => e);
    expect(isPortError(err, "Invalid")).toBe(true);
    const message = (err as Error).message;
    expect(message).toContain("hostpci0");
    expect(message).toContain("usb0");
    expect(message).not.toContain("usb1");
    expect(message).not.toContain("0000:01");
    expect(message).not.toContain("1234:5678");
    expect(fx.vms.size).toBe(0);
    expect(sequence(fx.calls).some((l) => l.endsWith("/status/start"))).toBe(false);
  });

  it("start refuses a drill VM that gained a passthrough device", async () => {
    const { fx, port } = make();
    const t = await port.prepare(BACKUP, { planId: "p" });
    const vm = fx.vms.get(9900);
    if (vm) vm.config.hostpci0 = "0000:01:00.0";
    await expect(port.start(t)).rejects.toSatisfy(forbidden);
    expect(fx.vms.get(9900)?.status).toBe("stopped");
  });

  it("allows a spice usb device", async () => {
    const fx = createFakePve();
    fx.restoredConfig = { ...fx.restoredConfig, usb0: "spice,usb3=1" };
    const { port } = make(fx);
    const t = await port.prepare(BACKUP, { planId: "p" });
    await expect(port.start(t)).resolves.toBeUndefined();
  });

  describe("SC5: restore budget (fake clock)", () => {
    const clocked = (over: Partial<ProxmoxDrillTargetOptions> = {}) => {
      let t = 0;
      const fx = createFakePve();
      fx.restorePolls = 40; // 40 polls of one minute: longer than the 30 minute task budget
      const port = createProxmoxDrillTarget({
        client: fx,
        node: NODE,
        storage: "scratch",
        range: RANGE,
        pollMs: 60_000,
        now: () => t,
        sleep: async (ms) => {
          t += ms;
        },
        ...over,
      });
      return { fx, port };
    };

    it("passes a 40 minute restore with the default budget", async () => {
      const { fx, port } = clocked();
      await expect(port.prepare(BACKUP, { planId: "p" })).resolves.toEqual({
        id: "9900",
        label: "drill-9900",
      });
      expect(fx.vms.has(9900)).toBe(true);
    });

    it("stops a restore that passes its own budget, and removes the VM", async () => {
      const { fx, port } = clocked({ restoreTimeoutMs: 10 * 60_000 });
      await expect(port.prepare(BACKUP, { planId: "p" })).rejects.toSatisfy((e: unknown) =>
        isPortError(e, "Unreachable"),
      );
      expect(fx.vms.size).toBe(0);
    });
  });
});
