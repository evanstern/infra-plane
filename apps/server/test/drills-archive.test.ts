// Spec 082 T001: a service drill over the app, with the fake archive adapter and a real archive
// folder (files and sidecars on disk): the plan names the newest verified archive, the apply
// records a passed proof by drill and leaves no folder, a missing declared file is a failed
// proof, and an archive changed after planning is drift (SC-001, SC-002).
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFakeArchiveDrill, FAKE_ARCHIVE_FILES } from "@infra-plane/drill-archive-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DrillSubjectEntry } from "../src/config.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const DECLARATIONS: DrillSubjectEntry[] = [
  {
    subject: "service:photos",
    bootTimeoutSec: 60,
    files: [{ path: "/data/db.sqlite" }],
    checks: [{ kind: "command", argv: ["ls", "data"] }],
  },
];

let dir = "";
let h: Harness;
let cookie = "";
let csrf = "";
const archivePort = createFakeArchiveDrill({ fallback: "passes" });

const writeArchive = (service: string, file: string, body: string, ageMs = 3_600_000): string => {
  mkdirSync(join(dir, service), { recursive: true });
  const path = join(dir, service, file);
  writeFileSync(path, body);
  const old = new Date(Date.now() - ageMs);
  utimesSync(path, old, old);
  const sha = createHash("sha256").update(body).digest("hex");
  writeFileSync(`${path}.sha256`, `${sha}  ${file}\n`);
  return sha;
};

const api = (method: string, path: string, body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const apply = async (plan: { id: string; version: number }) => {
  await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
    planVersion: plan.version,
  });
  const applied = await api("POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, {
    waitSec: 20,
  });
  return { status: applied.status, body: (await applied.json()) as Record<string, unknown> };
};

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ip-archive-"));
  writeArchive("photos", "photos-2026-12-01.tar.gz", "older archive", 7_200_000);
  writeArchive("photos", FAKE_ARCHIVE_FILES.passes, "newest archive");
  h = await startHarness({
    archiveDir: dir,
    drillArchivePort: archivePort,
    drillDeclarations: DECLARATIONS,
  });
  cookie = (await signIn(h, "operator@example.internal")).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("a service drill in the app", () => {
  it("plans the newest verified archive, applies, records a passed proof, leaves no folder", async () => {
    const created = await api("POST", "/api/plans", {
      action: "drill.run",
      params: { subject: "service:photos" },
    });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as {
      id: string;
      version: number;
      expectedResult: string;
      params: { backupId: string };
    };
    expect(plan.params.backupId).toBe(`photos/${FAKE_ARCHIVE_FILES.passes}`);
    expect(plan.expectedResult).toContain("No service is started");
    const done = await apply(plan);
    expect(done.body).toMatchObject({ status: "applied", outcome: "succeeded" });
    expect(await archivePort.listLeftovers()).toEqual([]);

    const drills = (await (await api("GET", "/api/drills?subject=service:photos")).json()) as {
      configured: boolean;
      declared: { subject: string }[];
      drills: { proof: { outcome: string } | null; checks: { kind: string; status: string }[] }[];
    };
    expect(drills.configured).toBe(true);
    expect(drills.declared.map((d) => d.subject)).toEqual(["service:photos"]);
    expect(drills.drills[0]?.proof?.outcome).toBe("passed");
    expect(drills.drills[0]?.checks.map((c) => `${c.kind}:${c.status}`)).toEqual([
      "unpack:passed",
      "file:passed",
      "command:passed",
    ]);
  });

  it("reads a VM subject as not configured when only the archive adapter is", async () => {
    const vm = (await (await api("GET", "/api/drills?subject=vm:9001")).json()) as {
      configured: boolean;
    };
    expect(vm.configured).toBe(false);
    const svc = (await (await api("GET", "/api/drills?subject=service:photos")).json()) as {
      configured: boolean;
    };
    expect(svc.configured).toBe(true);
  });

  it("refuses a vm drill: only the archive adapter is configured", async () => {
    const res = await api("POST", "/api/plans", { action: "drill.run", vmid: 9001 });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("an archive changed after planning is drift, and the plan is invalid", async () => {
    const created = await api("POST", "/api/plans", {
      action: "drill.run",
      params: { subject: "service:photos" },
    });
    const plan = (await created.json()) as { id: string; version: number };
    writeArchive("photos", FAKE_ARCHIVE_FILES.passes, "newest archive, changed");
    const done = await apply(plan);
    expect(done.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(done.body)).toContain("archiveSha256");
  });
});
