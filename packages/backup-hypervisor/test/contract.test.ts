import type { SubjectKey } from "@infra-plane/core";
import { backupSourceContract } from "@infra-plane/core/test/contract";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { describe, expect, it } from "vitest";
import { createHypervisorBackupSource } from "../src/index.js";

backupSourceContract("backup-hypervisor over hypervisor-fake", async () => {
  const fake = createFakeHypervisor({ taskDelayMs: 2 });
  const all = await fake.listBackups();
  const pick = (f: (b: (typeof all)[number]) => boolean) => {
    const b = all.find(f);
    if (!b) throw new Error("seeded backup missing");
    return { id: b.id, subject: `vm:${b.vmid}` as SubjectKey, sizeBytes: b.sizeBytes, at: b.at };
  };
  const dead = createFakeHypervisor();
  dead.setBackupsUnreachable(true);
  return {
    source: createHypervisorBackupSource(fake, { name: "demo-hypervisor" }),
    fixtures: {
      verified: pick((b) => b.verification === "ok"),
      mismatch: pick((b) => b.verification === "failed"),
      failedRun: pick((b) => b.outcome === "failed"),
    },
    unreachable: () => createHypervisorBackupSource(dead, { name: "dead" }),
    snapshot: async () =>
      JSON.stringify({ state: fake.snapshotState(), backups: await fake.listBackups() }),
    async cleanup() {},
  };
});

describe("backup-hypervisor mapping", () => {
  it("maps null verification to unverified and reports the orphaned VM's subject", async () => {
    const fake = createFakeHypervisor();
    const source = createHypervisorBackupSource(fake, { name: "hv" });
    const listed = await source.listBackups(new Date(Date.now() + 5000));
    expect(listed.some((b) => b.subject === "vm:9999")).toBe(true);
    const unverified = listed.filter((b) => b.verification.state === "unverified");
    expect(unverified.length).toBeGreaterThan(0);
    expect(unverified.every((b) => b.verification.checkedAt === null)).toBe(true);
    expect(source.kind).toBe("hypervisor");
    expect(source.name).toBe("hv");
  });

  it("throws Unreachable when the deadline has already passed", async () => {
    const source = createHypervisorBackupSource(createFakeHypervisor(), { name: "hv" });
    await expect(source.listBackups(new Date(Date.now() - 1))).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});

describe("backup-hypervisor jobs", () => {
  const later = () => new Date(Date.now() + 5000);

  it("reports the jobs capability and maps vmids to vm subjects", async () => {
    const source = createHypervisorBackupSource(createFakeHypervisor(), { name: "hv" });
    expect(source.capabilities().jobs).toBe(true);
    const report = await source.listJobs?.(later());
    expect(report?.jobs.map((j) => j.id)).toEqual(["demo-nightly", "demo-weekly"]);
    expect(report?.jobs[0]).toMatchObject({
      enabled: true,
      schedule: "02:00",
      storage: "backups",
      retention: "keep-daily=7, keep-weekly=4",
      subjects: ["vm:9001", "vm:9002"],
      selection: "list",
    });
    expect(report?.uncovered).toEqual(["vm:9004"]);
  });

  it("has no jobs capability and no listJobs when the hypervisor cannot report jobs", () => {
    const fake = createFakeHypervisor({ seed: { nodes: [], vms: [] } });
    const source = createHypervisorBackupSource(fake, { name: "hv" });
    expect(source.capabilities().jobs).toBeFalsy();
    expect(source.listJobs).toBeUndefined();
  });

  it("throws Unreachable when the deadline has already passed", async () => {
    const source = createHypervisorBackupSource(createFakeHypervisor(), { name: "hv" });
    await expect(source.listJobs?.(new Date(Date.now() - 1))).rejects.toMatchObject({
      code: "Unreachable",
    });
  });

  it("passes a port error from the hypervisor through", async () => {
    const dead = createFakeHypervisor();
    dead.setBackupsUnreachable(true);
    const source = createHypervisorBackupSource(dead, { name: "hv" });
    await expect(source.listJobs?.(later())).rejects.toMatchObject({ code: "Unreachable" });
  });
});
