// Spec 142: the sentence and facts each kind's head shows, built from loader data.
import { describe, expect, it } from "vitest";
import {
  deviceBrief,
  engineBrief,
  nodeBrief,
  serviceBrief,
  shareBrief,
  stackBrief,
  uptimeWords,
  vmBrief,
} from "../app/lib/entity-brief";

const GiB = 1024 ** 3;
const vm = {
  node: "node-example-01",
  vmid: 9001,
  name: "vm-example-01",
  status: "running",
  lock: null,
  cpu: { count: 4, used: 0.48 },
  memory: { used: 2 * GiB, max: 4 * GiB },
  disk: { used: null, max: 64 * GiB },
  uptimeSec: 12 * 86_400 + 3600,
  observedAt: "2026-12-16T10:00:00Z",
} as never as Parameters<typeof vmBrief>[0];

const forecast = (usedBytes: number) =>
  ({ points: [{ at: "2026-12-16T00:00:00Z", usedBytes, totalBytes: 64 * GiB }] }) as never;

describe("uptimeWords", () => {
  it("speaks days, hours and minutes, singular where it is one", () => {
    expect(uptimeWords(86_400)).toBe("1 day");
    expect(uptimeWords(3 * 3600 + 5)).toBe("3 hours");
    expect(uptimeWords(10)).toBe("1 minute");
    expect(uptimeWords(5 * 60)).toBe("5 minutes");
  });
});

describe("vmBrief", () => {
  it("says where a running VM is, for how long, and how many stacks run on it", () => {
    expect(vmBrief(vm, { stackCount: 3 }).sentence).toBe(
      "Running on node-example-01 for 12 days. 3 stacks run here.",
    );
    expect(vmBrief(vm, { stackCount: 1 }).sentence).toContain("1 stack runs here.");
    expect(vmBrief(vm, { stackCount: 0 }).sentence).toBe("Running on node-example-01 for 12 days.");
  });

  it("has CPU, memory and disk, with a bar each where the VM runs; memory is marked high from 90%", () => {
    const { facts } = vmBrief(
      { ...vm, memory: { used: 3.9 * GiB, max: 4 * GiB } },
      { stackCount: 0, diskForecast: forecast(38 * GiB) },
    );
    expect(facts.map((f) => f.label)).toEqual(["CPU", "Memory", "Disk"]);
    expect(facts[0]).toMatchObject({ value: "12%", note: "of 4 cores" });
    expect(facts[1]?.bar?.high).toBe(true);
    expect(facts[2]).toMatchObject({ value: "38.0 GiB of 64.0 GiB" });
    expect(facts[2]?.bar?.high).toBe(false);
  });

  it("shows the disk's size alone, with no bar, when no use is known", () => {
    const disk = vmBrief(vm, { stackCount: 0 }).facts[2];
    expect(disk).toEqual({ label: "Disk", value: "64.0 GiB" });
  });

  it("describes a stopped VM without bars", () => {
    const b = vmBrief({ ...vm, status: "stopped" } as typeof vm, { stackCount: 2 });
    expect(b.sentence).toBe("Stopped on node-example-01. 2 stacks are placed here.");
    expect(b.facts.every((f) => f.bar === undefined || f.label === "Disk")).toBe(true);
    expect(b.facts[0]).toEqual({ label: "CPU", value: "4 cores" });
  });

  it("puts the VMID, node, uptime and lock in the details", () => {
    expect(vmBrief(vm, { stackCount: 0 }).details.map((d) => d.label)).toEqual([
      "VMID",
      "Node",
      "Uptime",
      "Lock",
    ]);
  });
});

describe("the other kinds", () => {
  it("node: state and the VMs listed on it", () => {
    const vms = [vm, { ...vm, vmid: 2, status: "stopped" }, { ...vm, vmid: 3, node: "elsewhere" }];
    const b = nodeBrief({ id: "n1", name: "node-example-01", status: "online" }, vms as never);
    expect(b.sentence).toBe("Online. 2 VMs are listed on it, 1 running.");
    expect(b.facts.map((f) => `${f.label}:${f.value}`)).toEqual([
      "VMs:2",
      "Running:1",
      "Not running:1",
    ]);
    expect(nodeBrief({ id: "n1", name: "x", status: "offline" }, []).sentence).toBe(
      "Offline. No VMs are listed on it.",
    );
  });

  it("stack: where it runs and how many containers are up", () => {
    const host = {
      name: "docker-example-01",
      reachable: true,
      stacks: [{ name: "photos", workloads: 3, running: 2, notRunning: 1, unhealthy: 1 }],
    };
    const b = stackBrief(host, { name: "photos", workloads: [] }, { name: "vm-example-01" });
    expect(b.sentence).toBe(
      "Runs on docker-example-01 (VM vm-example-01). 2 of 3 containers running.",
    );
    expect(b.facts.map((f) => f.label)).toEqual(["Running", "Host", "Unhealthy"]);
    expect(b.facts[0]?.bar).toEqual({ value: 2, max: 3, high: true });
    expect(
      stackBrief({ ...host, reachable: false }, { name: "photos", workloads: [] }, null).sentence,
    ).toContain("not answering");
  });

  it("service: its placement, its backup expectation and its gaps", () => {
    const entry = {
      name: "photos",
      displayName: null,
      placement: { stack: "docker-example-01/photos" },
      backup: { expected: "none", reason: "rebuilt from source" },
      dependsOn: [{ service: "db", label: "reads" }],
    } as never;
    const b = serviceBrief(entry, { gaps: 2, vm: { name: "vm-example-01" } });
    expect(b.sentence).toBe("Runs as stack photos on docker-example-01. Depends on 1 service.");
    expect(b.facts.map((f) => `${f.label}:${f.value}`)).toEqual([
      "Runs on:vm-example-01",
      "Backup:not needed",
      "Coverage:2 gaps",
    ]);
    expect(
      serviceBrief({ ...(entry as object), placement: null, dependsOn: [] } as never, {
        gaps: 0,
        vm: null,
      }).sentence,
    ).toBe("Not placed on any stack, host or VM yet.");
  });

  it("share: protocols, how full, mounts", () => {
    const share = {
      key: "share:nas-example/media",
      instance: "nas-example",
      name: "media",
      volume: null,
      protocols: ["smb", "nfs"],
      usedBytes: 20 * GiB,
      quotaBytes: 100 * GiB,
      capacity: "ok",
      fillDate: null,
      mounts: [{}, {}],
      at: "x",
    };
    const b = shareBrief({ share, forecast: { points: [] } } as never);
    expect(b.sentence).toBe("A smb and nfs share on nas-example; it has room.");
    expect(b.facts.map((f) => `${f.label}:${f.value}`)).toEqual([
      "Used:20.0 GiB of 100.0 GiB",
      "Volume:none",
      "Mounts:2",
    ]);
  });

  it("engine: adapter, state and citations", () => {
    const b = engineBrief({
      engine: {
        name: "wiki",
        adapter: "akashic",
        personal: true,
        kind: "document",
        state: "slow",
        citations: { count: 5, answersCiting: 3, answers: 9 },
      },
      runsOn: null,
      latency: { medianMs: 120, p95Ms: 300, searches: 4 },
    } as never);
    expect(b.sentence).toBe(
      "A personal document context engine on the akashic adapter, answering slowly.",
    );
    expect(b.facts.map((f) => f.label)).toEqual(["Adapter", "Median search", "Cited, 7 days"]);
  });

  it("device: state, who saw it, address, vendor, ports", () => {
    const b = deviceBrief({
      key: "mac:aa",
      state: "unknown",
      mac: "aa:bb",
      ip: null,
      hostname: null,
      vendor: null,
      name: null,
      ports: null,
      sources: ["a", "b"],
      catalogName: null,
    } as never);
    expect(b.sentence).toBe("A discovered device, unknown, seen by 2 discovery sources.");
    expect(b.facts.map((f) => `${f.label}:${f.value}`)).toEqual([
      "Address:aa:bb",
      "Vendor:unknown",
      "Open ports:not scanned",
    ]);
  });
});
