import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  type PveFixture,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

let fixture: PveFixture;
let hv: ReturnType<typeof createProxmoxHypervisor>;
beforeAll(async () => {
  fixture = await startPveFixture();
  hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
  });
});
afterAll(() => fixture.close());

const jobsOf = async () => {
  const res = await hv.listBackupJobs?.();
  if (!res) throw new Error("listBackupJobs is missing");
  return res;
};

describe("proxmox backup jobs", () => {
  it("reports the backupJobs capability", () => {
    expect(hv.capabilities().backupJobs).toBe(true);
  });

  it("resolves an all-guests job minus its exclude list, qemu guests only", async () => {
    const job = (await jobsOf()).jobs.find((j) => j.id === "job-all");
    expect(job).toMatchObject({
      enabled: true,
      selection: "all",
      schedule: "sat 02:00",
      storage: "backups",
    });
    expect([...(job?.vmids ?? [])].sort((a, b) => a - b)).toEqual([101, 102, 105, 106, 107, 201]);
  });

  it("resolves a vmid list job as listed", async () => {
    const job = (await jobsOf()).jobs.find((j) => j.id === "job-list");
    expect(job?.selection).toBe("list");
    expect([...(job?.vmids ?? [])].sort((a, b) => a - b)).toEqual([103, 999]);
  });

  it("resolves a pool job through the pool's members, dropping containers", async () => {
    const job = (await jobsOf()).jobs.find((j) => j.id === "job-pool");
    expect(job?.selection).toBe("pool");
    expect(job?.vmids).toEqual([106]);
    expect(fixture.requests).toContain("GET /pools/tier-one");
  });

  it("keeps only the guests of the node a job is limited to", async () => {
    const job = (await jobsOf()).jobs.find((j) => j.id === "job-node");
    expect(job?.selection).toBe("all");
    expect(job?.vmids).toEqual([201]);
  });

  it("reads a disabled job as not enabled", async () => {
    const job = (await jobsOf()).jobs.find((j) => j.id === "job-off");
    expect(job?.enabled).toBe(false);
    expect(job?.vmids).toEqual([104]);
  });

  it("writes retention as text from prune-backups or the legacy maxfiles", async () => {
    const { jobs } = await jobsOf();
    expect(jobs.find((j) => j.id === "job-all")?.retention).toBe("keep-daily=7, keep-weekly=4");
    expect(jobs.find((j) => j.id === "job-pool")?.retention).toBe("keep-last=3");
    expect(jobs.find((j) => j.id === "job-list")?.retention).toBeNull();
  });

  it("takes the uncovered guests from the API, qemu only", async () => {
    expect((await jobsOf()).uncovered).toEqual([104]);
    expect(fixture.requests).toContain("GET /cluster/backup-info/not-backed-up");
  });
});
