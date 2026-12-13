// T012 (spec 062): the resource routes over HTTP: allocation, metrics, hints, transcodes, every
// read audited, and disk growth through the plans API.
import { createFakeMediaServer } from "@infra-plane/media-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness({
    media: [{ port: createFakeMediaServer({ name: "media-example" }), entity: "vm:9003" }],
    diskCeilingGiB: 200,
  });
});
afterAll(async () => {
  await h.close();
});

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const signInOperator = async (): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  if (!r.cookie) throw new Error("no session cookie");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  return { cookie: r.cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const api = (op: Operator, method: string, path: string, body?: unknown) =>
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
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;

interface Resources {
  supported: boolean;
  vmid: number;
  cores: number;
  disks: { id: string; sizeGiB: number }[];
  devices: { id: string; kind: string; name: string }[];
  readAt: string;
}

describe("capabilities", () => {
  it("states what the adapter offers", async () => {
    const op = await signInOperator();
    const res = await api(op, "GET", "/api/vms/capabilities");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      resources: true,
      metrics: true,
      resizeDisk: true,
      console: true,
      nodeMetrics: true,
    });
  });
});

describe("resource reads", () => {
  it("serves allocation with the passed-through GPU, and audits the read", async () => {
    const op = await signInOperator();
    const res = await api(op, "GET", "/api/vms/9003/resources");
    expect(res.status).toBe(200);
    const body = await json<Resources>(res);
    expect(body.supported).toBe(true);
    expect(body.devices.some((d) => d.kind === "gpu")).toBe(true);
    expect(body.disks.length).toBeGreaterThan(0);
    const audits = await h.audits();
    expect(audits.some((a) => a.tool === "get_vm_resources" && a.outcome === "succeeded")).toBe(
      true,
    );
  });

  it("serves metrics for a timeframe and refuses a bad one", async () => {
    const op = await signInOperator();
    const day = await json<{ timeframe: string; points: unknown[]; readAt: string }>(
      await api(op, "GET", "/api/vms/9003/metrics"),
    );
    expect(day.timeframe).toBe("day");
    expect(day.points.length).toBeGreaterThan(0);
    const week = await json<{ timeframe: string }>(
      await api(op, "GET", "/api/vms/9003/metrics?timeframe=week"),
    );
    expect(week.timeframe).toBe("week");
    expect((await api(op, "GET", "/api/vms/9003/metrics?timeframe=year")).status).toBe(400);
    expect((await h.audits()).some((a) => a.tool === "get_vm_metrics")).toBe(true);
  });

  it("serves hints with evidence", async () => {
    const op = await signInOperator();
    const kinds: string[] = [];
    for (const vmid of [9001, 9002, 9003, 9004]) {
      const body = await json<{ supported: boolean; hints: { kind: string; evidence: unknown }[] }>(
        await api(op, "GET", `/api/vms/${vmid}/hints`),
      );
      expect(body.supported).toBe(true);
      for (const hint of body.hints) kinds.push(hint.kind);
    }
    expect(kinds).toContain("cpu-over");
    expect(kinds).toContain("mem-over");
    expect((await h.audits()).some((a) => a.tool === "get_rightsizing_hints")).toBe(true);
  });

  it("answers 404 for an unknown VM and 400 for a bad id", async () => {
    const op = await signInOperator();
    const unknown = await api(op, "GET", "/api/vms/123456/resources");
    expect(unknown.status).toBe(404);
    expect((await json<{ error: { code: string } }>(unknown)).error.code).toBe("not-found");
    expect((await api(op, "GET", "/api/vms/abc/resources")).status).toBe(400);
  });

  it("needs an operator session and refuses agent keys", async () => {
    expect((await h.app.request("/api/vms/9003/resources")).status).toBe(401);
    const op = await signInOperator();
    const res = await h.app.request("/api/vms/9003/resources", {
      headers: { cookie: `ip_session=${op.cookie}`, authorization: "Bearer ipk_example" },
    });
    expect(res.status).toBe(401);
  });
});

describe("node resource reads (spec 106)", () => {
  it("serves a node's allocation and history, and audits both reads", async () => {
    const op = await signInOperator();
    const res = await json<{ supported: boolean; node: string; cores: number; readAt: string }>(
      await api(op, "GET", "/api/nodes/node-a/resources"),
    );
    expect(res).toMatchObject({ supported: true, node: "node-a" });
    expect(res.cores).toBeGreaterThan(0);
    const week = await json<{ timeframe: string; points: unknown[] }>(
      await api(op, "GET", "/api/nodes/node-a/metrics?timeframe=week"),
    );
    expect(week.timeframe).toBe("week");
    expect(week.points).toHaveLength(336);
    const day = await json<{ timeframe: string }>(
      await api(op, "GET", "/api/nodes/node-a/metrics"),
    );
    expect(day.timeframe).toBe("day");
    const audits = await h.audits();
    for (const tool of ["get_node_resources", "get_node_metrics"]) {
      expect(audits.some((a) => a.tool === tool && a.outcome === "succeeded")).toBe(true);
    }
  });

  it("answers 404 for an unknown node, 400 for a bad timeframe, and needs a session", async () => {
    const op = await signInOperator();
    const unknown = await api(op, "GET", "/api/nodes/no-such-node/metrics");
    expect(unknown.status).toBe(404);
    expect((await json<{ error: { code: string } }>(unknown)).error.code).toBe("not-found");
    expect((await api(op, "GET", "/api/nodes/node-a/metrics?timeframe=year")).status).toBe(400);
    expect((await h.app.request("/api/nodes/node-a/resources")).status).toBe(401);
  });
});

describe("transcodes", () => {
  it("lists the media server's transcodes on the VM it is placed on", async () => {
    const op = await signInOperator();
    const body = await json<{
      supported: boolean;
      servers: { name: string; reachable: boolean }[];
      transcodes: { server: string; hardware: boolean | null }[];
    }>(await api(op, "GET", "/api/vms/9003/transcodes"));
    expect(body.supported).toBe(true);
    expect(body.servers).toEqual([{ name: "media-example", kind: "fake", reachable: true }]);
    expect(body.transcodes).toHaveLength(2);
    expect(body.transcodes.filter((t) => t.hardware === false)).toHaveLength(1);
  });

  it("says nothing is placed on another VM", async () => {
    const op = await signInOperator();
    const body = await json<{ supported: boolean; reason: string }>(
      await api(op, "GET", "/api/vms/9001/transcodes"),
    );
    expect(body.supported).toBe(false);
    expect(body.reason).toContain("no media server");
  });
});

describe("disk growth through the plans API", () => {
  it("plans a larger size, refuses smaller and above-ceiling, and applies", async () => {
    const op = await signInOperator();
    const before = await json<Resources>(await api(op, "GET", "/api/vms/9001/resources"));
    const disk = before.disks[0];
    if (!disk) throw new Error("no disk");
    const grow = (newSizeGiB: number) =>
      api(op, "POST", "/api/plans", {
        action: "vm.disk.grow",
        vmid: 9001,
        params: { disk: disk.id, newSizeGiB },
      });

    const smaller = await grow(disk.sizeGiB - 1);
    expect(smaller.status).toBe(422);
    expect((await json<{ error: { code: string } }>(smaller)).error.code).toBe("vm.disk_shrink");
    const tooBig = await grow(201);
    expect((await json<{ error: { code: string } }>(tooBig)).error.code).toBe("vm.disk_ceiling");

    const planned = await grow(disk.sizeGiB + 16);
    expect(planned.status).toBe(201);
    const plan = await json<{ id: string; version: number }>(planned);
    const approved = await api(op, "POST", `/api/plans/${encodeURIComponent(plan.id)}/approve`, {
      planVersion: plan.version,
    });
    expect(approved.status).toBe(200);
    const applied = await api(op, "POST", `/api/plans/${encodeURIComponent(plan.id)}/apply`, {
      waitSec: 5,
    });
    expect(applied.status).toBe(200);
    const after = await json<Resources>(await api(op, "GET", "/api/vms/9001/resources"));
    expect(after.disks[0]?.sizeGiB).toBe(disk.sizeGiB + 16);
  });
});
