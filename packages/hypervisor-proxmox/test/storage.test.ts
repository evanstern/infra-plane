// Spec 108 T002: Proxmox storage pools as storage-port volumes, against the PVE fixture server.
import { PortError } from "@infra-plane/core";
import { storageContract } from "@infra-plane/core/test/contract";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createProxmoxStorage, createPveClient } from "../src/index.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  type PveFixture,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

const GIB = 1024 ** 3;
const future = () => new Date(Date.now() + 5000);

const connect = (f: PveFixture, tokenSecret = FIXTURE_TOKEN_SECRET) =>
  createProxmoxStorage({
    instance: "pve-pools",
    client: createPveClient({
      baseUrl: f.baseUrl,
      tokenId: FIXTURE_TOKEN_ID,
      tokenSecret,
    }),
  });

let fixture: PveFixture;
beforeAll(async () => {
  fixture = await startPveFixture();
});
afterAll(() => fixture.close());
afterEach(() => fixture.offlineNodes.clear());

describe("proxmox storage adapter", () => {
  it("declares volumes and history, no shares or quotas", () => {
    expect(connect(fixture).capabilities()).toEqual({
      volumes: true,
      shares: false,
      quotas: false,
      history: true,
    });
    expect(connect(fixture).kind).toBe("proxmox");
  });

  it("lists a shared pool once, local pools per node, inactive as unknown, disabled left out", async () => {
    const vols = await connect(fixture).listVolumes(future());
    const ids = vols.map((v) => v.id).sort();
    expect(ids).toEqual(["backups", "pve-a/cold", "pve-a/local-lvm", "pve-b/local-lvm"]);
    const by = (id: string) => vols.find((v) => v.id === id);
    expect(by("backups")).toMatchObject({
      name: "backups",
      status: "normal",
      totalBytes: 1000 * GIB,
      usedBytes: 500 * GIB,
    });
    expect(by("pve-a/local-lvm")).toMatchObject({
      status: "normal",
      totalBytes: 200 * GIB,
      usedBytes: 50 * GIB,
    });
    expect(by("pve-a/cold")).toMatchObject({
      status: "unknown",
      totalBytes: null,
      usedBytes: null,
    });
    expect(ids.some((id) => id.endsWith("/off") || id === "off")).toBe(false);
  });

  it("skips an offline node", async () => {
    fixture.offlineNodes.add("pve-b");
    fixture.requests.length = 0;
    const ids = (await connect(fixture).listVolumes(future())).map((v) => v.id);
    expect(ids).not.toContain("pve-b/local-lvm");
    expect(ids).toContain("backups");
    expect(fixture.requests).not.toContain("GET /nodes/pve-b/storage");
  });

  it("throws Unsupported for shares", async () => {
    await expect(connect(fixture).listShares(future())).rejects.toMatchObject({
      code: "Unsupported",
    });
  });

  it("maps rrddata to history points, skipping rows with no data", async () => {
    const points = (await connect(fixture).volumeHistory?.("pve-a/local-lvm", 30, future())) ?? [];
    expect(points).toHaveLength(29);
    expect(points[0]?.at.getTime()).toBeLessThan(points[28]?.at.getTime() ?? 0);
    expect(points[28]).toMatchObject({ totalBytes: 200 * GIB, usedBytes: 50 * GIB });
    expect(points[27]?.usedBytes).toBe(49 * GIB);
    const month = fixture.requests.filter((r) => r.endsWith("/storage/local-lvm/rrddata"));
    expect(month.length).toBeGreaterThan(0);
  });

  it("reads a shared pool's history from a node and honours the days window", async () => {
    const points = (await connect(fixture).volumeHistory?.("backups", 7, future())) ?? [];
    expect(points.length).toBeGreaterThan(0);
    expect(points.length).toBeLessThan(10);
  });

  it("puts no credential in an error", async () => {
    const bad = connect(fixture, "not-the-secret-value");
    const err = await bad.listVolumes(future()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Forbidden");
    expect((err as PortError).message).not.toContain("not-the-secret-value");
    expect((err as PortError).message).not.toContain(FIXTURE_TOKEN_SECRET);
  });
});

storageContract("storage-proxmox (fixture server)", async () => {
  const f = await startPveFixture();
  const closed = await startPveFixture();
  const deadUrl = closed.baseUrl;
  await closed.close();
  return {
    port: createProxmoxStorage({
      instance: "pve-pools",
      client: createPveClient({
        baseUrl: f.baseUrl,
        tokenId: FIXTURE_TOKEN_ID,
        tokenSecret: FIXTURE_TOKEN_SECRET,
      }),
      clock: () => new Date(),
    }),
    fixtures: {
      volume: { id: "pve-a/local-lvm", name: "pve-a/local-lvm", status: "normal" },
      degradedVolume: { id: "pve-a/cold", name: "pve-a/cold", status: "unknown" },
      historyVolumeId: "pve-a/local-lvm",
      share: { name: "none", volumeId: null },
    },
    unreachable: () =>
      createProxmoxStorage({
        instance: "pve-pools",
        client: createPveClient({
          baseUrl: deadUrl,
          tokenId: FIXTURE_TOKEN_ID,
          tokenSecret: FIXTURE_TOKEN_SECRET,
          timeoutMs: 1000,
        }),
      }),
    forbidden: () =>
      createProxmoxStorage({
        instance: "pve-pools",
        client: createPveClient({
          baseUrl: f.baseUrl,
          tokenId: FIXTURE_TOKEN_ID,
          tokenSecret: "wrong-secret",
        }),
      }),
    cleanup: () => f.close(),
  };
});
