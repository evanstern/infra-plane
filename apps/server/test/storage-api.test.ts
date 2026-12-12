// Spec 060 T014: GET /api/storage/* over HTTP, audited as reads; 404 for every route without
// storage; a stale mount is remounted through the plans API and the Timeline records it. Fakes only.
import { createStorageService } from "@infra-plane/core";
import { createDemoMounts } from "@infra-plane/mount-fake";
import { createDemoStorage } from "@infra-plane/storage-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedDemoCapacityHistory } from "../src/storage-wiring.js";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const enc = encodeURIComponent;
interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const call = (h: Harness, op: Operator, path: string, method = "GET", body?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe("storage routes with storage configured", () => {
  let h: Harness;
  let op: Operator;
  let mounts: ReturnType<typeof createDemoMounts>;
  beforeAll(async () => {
    const clock = () => new Date();
    const store = createMemoryStore();
    await seedDemoCapacityHistory(store, clock());
    const demo = createDemoStorage({ clock });
    mounts = createDemoMounts({ clock });
    const storage = createStorageService({
      clock,
      store,
      instances: demo.instances,
      probes: [{ port: mounts.probe, timeoutMs: 1000 }],
      mounts: mounts.mounts.map((m) => ({ ...m })),
    });
    await storage.refreshNow();
    h = await startHarness({ storage });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });
  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("lists instances and probes, audited", async () => {
    const res = await call(h, op, "/api/storage/instances");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { name: string; reachable: boolean }[];
    expect(body.map((i) => i.name)).toEqual(["nas-a", "nas-b"]);
    expect(body.every((i) => i.reachable)).toBe(true);
    expect((await lastAudit("storage.instances"))?.outcome).toBe("succeeded");
    const probes = (await (await call(h, op, "/api/storage/probes")).json()) as {
      name: string;
      mounts: number;
    }[];
    expect(probes).toMatchObject([{ name: "demo-probe", mounts: 3 }]);
    expect((await lastAudit("storage.probes"))?.outcome).toBe("succeeded");
  });

  it("lists shares and one share with its forecast", async () => {
    const shares = (await (await call(h, op, "/api/storage/shares")).json()) as {
      key: string;
      capacity: string;
    }[];
    expect(shares).toHaveLength(5);
    expect(shares.find((s) => s.key === "share:nas-a/media")?.capacity).toBe("filling");
    expect((await lastAudit("storage.shares"))?.outcome).toBe("succeeded");
    const res = await call(h, op, "/api/storage/shares/nas-a/media");
    expect(res.status).toBe(200);
    const d = (await res.json()) as {
      share: { mounts: { state: string }[] };
      forecast: { fillDate: string | null; points: unknown[] };
    };
    expect(d.share.mounts[0]?.state).toBe("ok");
    expect(d.forecast.fillDate).not.toBeNull();
    expect(d.forecast.points.length).toBeGreaterThan(24);
    expect((await lastAudit("storage.share"))?.target).toMatchObject({
      entity: "share:nas-a/media",
    });
  });

  it("answers the report and a forecast by subject", async () => {
    const r = (await (await call(h, op, "/api/storage/report")).json()) as {
      subjects: { type: string }[];
      instances: unknown[];
    };
    expect(new Set(r.subjects.map((s) => s.type))).toEqual(new Set(["share", "volume"]));
    expect(r.instances).toHaveLength(2);
    const f = await call(h, op, `/api/storage/forecast/${enc("share:nas-a/media")}`);
    expect(f.status).toBe(200);
    expect(((await f.json()) as { state: string }).state).toBe("filling");
    expect((await lastAudit("storage.forecast"))?.outcome).toBe("succeeded");
  });

  it("refuses unknown names with the registry codes, audited as refused", async () => {
    const a = await call(h, op, "/api/storage/shares/nas-z/media");
    expect(a.status).toBe(404);
    expect(((await a.json()) as { error: { code: string } }).error.code).toBe(
      "storage.unknown_instance",
    );
    const b = await call(h, op, "/api/storage/shares/nas-a/nope");
    expect(((await b.json()) as { error: { code: string } }).error.code).toBe(
      "storage.unknown_share",
    );
    const c = await call(h, op, `/api/storage/forecast/${enc("bogus")}`);
    expect(c.status).toBe(400);
    expect((await lastAudit("storage.forecast"))?.outcome).toBe("refused");
  });

  it("a stale mount is remounted through a plan; the Timeline records storage.remount", async () => {
    mounts.probe.setState("web-01.example.internal", "/mnt/media", "stale");
    const params = {
      host: "web-01.example.internal",
      mountPoint: "/mnt/media",
      share: "nas-a/media",
    };
    const p = await call(h, op, "/api/plans", "POST", { action: "storage.remount", params });
    expect(p.status).toBe(201);
    const plan = (await p.json()) as { id: string; version: number };
    expect(
      (
        await call(h, op, `/api/plans/${enc(plan.id)}/approve`, "POST", {
          planVersion: plan.version,
        })
      ).status,
    ).toBe(200);
    const applied = await call(h, op, `/api/plans/${enc(plan.id)}/apply`, "POST", {});
    expect(applied.status).toBeLessThan(300);
    for (let i = 0; i < 50; i++) {
      const v = (await (await call(h, op, `/api/plans/${enc(plan.id)}`)).json()) as {
        status: string;
      };
      if (v.status !== "applying" && v.status !== "approved") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const share = (await (await call(h, op, "/api/storage/shares/nas-a/media")).json()) as {
      share: { mounts: { state: string }[] };
    };
    expect(share.share.mounts[0]?.state).toBe("ok");
    const tl = await call(h, op, `/api/timeline?kinds=storage.remount`);
    expect(tl.status).toBe(200);
    expect(JSON.stringify(await tl.json())).toContain("storage.remount");
  });
});

describe("spec 082: re-scan and declared shares over HTTP", () => {
  let h: Harness;
  let op: Operator;
  let demo: ReturnType<typeof createDemoStorage>;
  beforeAll(async () => {
    const clock = () => new Date();
    demo = createDemoStorage({ clock });
    const storage = createStorageService({
      clock,
      store: createMemoryStore(),
      instances: demo.instances,
      declaredShares: demo.declared.map((d) => ({ ...d })),
    });
    await storage.refreshNow();
    h = await startHarness({ storage });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });
  const nasB = () => demo.instances.find((i) => i.instance === "nas-b");
  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("lists an instance's shares with the hidden declared one and its reason", async () => {
    const res = await call(h, op, "/api/storage/instances/nas-b/shares");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      note: string | null;
      instance: { hiddenCount: number; accessMode: string };
      entries: { name: string; visibility: string; reason: { code: string; fix: string } | null }[];
    };
    expect(body.note).toBe("Only shares this account can read are listed.");
    expect(body.instance).toMatchObject({ hiddenCount: 1, accessMode: "fileStation" });
    const hidden = body.entries.find((e) => e.name === "downloads");
    expect(hidden).toMatchObject({ visibility: "not-visible", reason: { code: "no-read-access" } });
    expect(hidden?.reason?.fix).toContain("infra-plane-ro");
    expect(body.entries.filter((e) => e.visibility === "visible")).toHaveLength(3);
    expect((await call(h, op, "/api/storage/instances/nas-z/shares")).status).toBe(404);
  });

  it("a re-scan picks up a change and grants show a hidden share as normal; it is audited", async () => {
    nasB()?.setShareUse("scratch", 123_000_000_000);
    nasB()?.setShareHidden("downloads", false);
    const res = await call(h, op, "/api/storage/rescan", "POST", { instance: "nas-b" });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { instances: { name: string; hiddenCount: number }[] };
    expect(out.instances).toMatchObject([{ name: "nas-b", hiddenCount: 0 }]);
    expect((await lastAudit("storage.rescan"))?.target).toMatchObject({ instance: "nas-b" });
    const shares = (await (await call(h, op, "/api/storage/shares")).json()) as {
      key: string;
      usedBytes: number;
    }[];
    expect(shares.find((s) => s.key === "share:nas-b/scratch")?.usedBytes).toBe(123_000_000_000);
    expect(shares.some((s) => s.key === "share:nas-b/downloads")).toBe(true);
    const all = await call(h, op, "/api/storage/rescan", "POST", {});
    expect(((await all.json()) as { instances: unknown[] }).instances).toHaveLength(2);
    expect((await call(h, op, "/api/storage/rescan", "POST", { instance: "x" })).status).toBe(404);
  });

  it("declares and removes a share; a file declaration is refused with 409", async () => {
    const add = await call(h, op, "/api/storage/instances/nas-a/declared-shares", "POST", {
      name: "archive",
      note: "later",
    });
    expect(add.status).toBe(200);
    expect(await add.json()).toMatchObject({
      name: "archive",
      declared: "app",
      visibility: "not-visible",
    });
    expect((await lastAudit("storage.declare_share"))?.outcome).toBe("succeeded");
    const bad = await call(h, op, "/api/storage/instances/nas-a/declared-shares", "POST", {
      name: "a/b",
    });
    expect(bad.status).toBe(400);
    const del = await call(h, op, "/api/storage/instances/nas-a/declared-shares/archive", "DELETE");
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ instance: "nas-a", name: "archive", removed: true });
    const file = await call(
      h,
      op,
      "/api/storage/instances/nas-b/declared-shares/downloads",
      "DELETE",
    );
    expect(file.status).toBe(409);
    expect(((await file.json()) as { error: { code: string } }).error.code).toBe(
      "storage.share_from_file",
    );
    expect((await lastAudit("storage.undeclare_share"))?.outcome).toBe("refused");
  });
});

describe("storage routes without storage", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("every route answers 404", async () => {
    for (const path of [
      "/api/storage/instances",
      "/api/storage/probes",
      "/api/storage/shares",
      "/api/storage/shares/nas-a/media",
      "/api/storage/report",
      "/api/storage/instances/nas-a/shares",
      `/api/storage/forecast/${enc("share:nas-a/media")}`,
    ]) {
      const res = await call(h, op, path);
      expect(res.status, path).toBe(404);
    }
  });
});
