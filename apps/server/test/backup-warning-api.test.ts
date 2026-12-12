// Spec 081 SC3 and SC4 over HTTP: a backup plan above the limit carries backup.too-big; the plan
// page's approval with the override succeeds and the approval record and the audit entry hold the
// code; an approval without it, or through chat, is refused with plan.warning-not-overridden (422).
import { createFakeHypervisor, defaultSeed } from "@infra-plane/hypervisor-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const GB = 1e9;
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

const newPlan = async (vmid: number) => {
  const res = await call("POST", "/api/plans", { action: "vm.backup", vmid });
  expect(res.status).toBe(201);
  return (await res.json()) as {
    id: string;
    version: number;
    warnings?: { code: string; message: string }[];
    backupEstimate?: { bytes: number; basis: string };
  };
};

beforeAll(async () => {
  // No seeded backups: the estimate is then the disk sizes alone.
  const hypervisor = createFakeHypervisor({ seed: { ...defaultSeed(), backups: [] } });
  hypervisor.setBackupDisks(9001, [
    { key: "scsi0", sizeBytes: 250 * GB, included: true, backupOption: null, physical: false },
  ]);
  hypervisor.setBackupDisks(9002, [
    { key: "scsi0", sizeBytes: 200 * GB, included: true, backupOption: null, physical: false },
  ]);
  h = await startHarness({ hypervisor, configEnv: { IP_BACKUP_VM_STORAGE: "backups" } });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(() => h.close());

describe("backup size warning over HTTP", () => {
  it("SC3: above the limit the plan carries the warning; at the limit it does not", async () => {
    const big = await newPlan(9001);
    expect(big.warnings?.map((w) => w.code)).toEqual(["backup.too-big"]);
    expect(big.backupEstimate).toEqual({ bytes: 250 * GB, basis: "disk-sizes" });
    const exact = await newPlan(9002);
    expect(exact.warnings).toBeUndefined();
  });

  it("SC4: refuses an approval without the override, and one through chat even with it", async () => {
    const p = await newPlan(9001);
    const plain = await call("POST", `/api/plans/${p.id}/approve`, { planVersion: p.version });
    expect(plain.status).toBe(422);
    expect(((await plain.json()) as { error: { code: string } }).error.code).toBe(
      "plan.warning-not-overridden",
    );
    const chat = await call("POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
      via: "chat",
      overrideWarnings: ["backup.too-big"],
    });
    expect(chat.status).toBe(422);
    const wrong = await call("POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
      overrideWarnings: ["something.else"],
    });
    expect(wrong.status).toBe(422);
    const still = (await (await call("GET", `/api/plans/${p.id}`)).json()) as { status: string };
    expect(still.status).toBe("pending");
  });

  it("SC4: approves with the override; the approval record and the audit entry hold the code", async () => {
    const p = await newPlan(9001);
    const res = await call("POST", `/api/plans/${p.id}/approve`, {
      planVersion: p.version,
      via: "plan-page",
      overrideWarnings: ["backup.too-big"],
    });
    expect(res.status).toBe(200);
    const detail = (await (await call("GET", `/api/plans/${p.id}`)).json()) as {
      status: string;
      approval: { overriddenWarnings?: string[] } | null;
    };
    expect(detail.status).toBe("approved");
    expect(detail.approval?.overriddenWarnings).toEqual(["backup.too-big"]);
    const entry = (await h.audits()).find(
      (e) => e.tool === "approve" && e.outcome === "succeeded" && e.planId === p.id,
    );
    expect(entry?.args).toMatchObject({ overrideWarnings: ["backup.too-big"] });
  });

  it("SC5: a plan without a warning approves with no override", async () => {
    const p = await newPlan(9002);
    const res = await call("POST", `/api/plans/${p.id}/approve`, { planVersion: p.version });
    expect(res.status).toBe(200);
  });

  it("a rejection needs no override", async () => {
    const p = await newPlan(9001);
    const res = await call("POST", `/api/plans/${p.id}/reject`, { planVersion: p.version });
    expect(res.status).toBe(200);
  });
});
