// Spec 065 T001: the tailscale adapter against recorded JSON fixtures; no network.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expiryContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createTailscaleExpiry, type FetchLike } from "../src/index.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const fixture = (n: string): unknown => JSON.parse(readFileSync(join(dir, n), "utf8"));
const soon = () => new Date(Date.now() + 5_000);
const KEY = "tskey-api-example-not-a-real-key";

interface Call {
  url: string;
  headers: Record<string, string>;
}
const fakeFetch = (status: number, body: unknown) => {
  const calls: Call[] = [];
  const f: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { f, calls };
};

const build = (status = 200, body: unknown = fixture("devices.json"), extra = {}) => {
  const ff = fakeFetch(status, body);
  return {
    ...ff,
    port: createTailscaleExpiry({
      name: "ts-example",
      tailnet: "tail-example.ts.net",
      apiKey: KEY,
      fetch: ff.f,
      ...extra,
    }),
  };
};

describe("tailscale adapter", () => {
  it("maps expires to vpn-key items and connectedToControl and lastSeen to tunnels", async () => {
    const { port } = build();
    const read = await port.read(soon());
    expect(read.items.map((i) => [i.id, i.kind, i.notAfter.toISOString()])).toEqual([
      ["ts-example:vpn-key:docker-example-01", "vpn-key", "2027-01-20T00:00:00.000Z"],
      ["ts-example:vpn-key:laptop-example", "vpn-key", "2026-12-20T00:00:00.000Z"],
    ]);
    expect(read.tunnels.map((t) => [t.subject, t.online, t.lastSeen?.toISOString()])).toEqual([
      ["docker-example-01", true, "2026-12-12T05:00:00.000Z"],
      ["laptop-example", false, "2026-12-12T04:10:00.000Z"],
      ["router-example", true, "2026-12-12T05:01:00.000Z"],
    ]);
  });

  it("gives a device with keyExpiryDisabled no item but still a tunnel", async () => {
    const read = await build().port.read(soon());
    expect(read.items.some((i) => i.subject === "router-example")).toBe(false);
    expect(read.tunnels.some((t) => t.subject === "router-example")).toBe(true);
  });

  it("places a device on a VM whose name matches its hostname exactly", async () => {
    const { port } = build(200, fixture("devices.json"), {
      entityOf: (h: string) => (h === "docker-example-01" ? "vm:9001" : null),
    });
    const read = await port.read(soon());
    expect(read.items.find((i) => i.subject === "docker-example-01")?.entity).toBe("vm:9001");
    expect(read.items.find((i) => i.subject === "laptop-example")?.entity).toBeNull();
    expect(read.tunnels.find((t) => t.subject === "docker-example-01")?.entity).toBe("vm:9001");
  });

  it("sends the key only in the Authorization header, to the devices endpoint", async () => {
    const { port, calls } = build();
    await port.read(soon());
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://api.tailscale.com/api/v2/tailnet/tail-example.ts.net/devices?fields=all",
    );
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0]?.url).not.toContain(KEY);
  });

  it("throws Forbidden on a 401 and never puts the key in the message", async () => {
    const { port } = build(401, fixture("unauthorized.json"));
    const err = await port.read(soon()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toMatchObject({ code: "Forbidden" });
    expect(String((err as Error).message)).not.toContain(KEY);
  });

  it("maps 404 to NotFound, 500 to Unreachable and a bad body to Invalid", async () => {
    await expect(build(404, {}).port.read(soon())).rejects.toMatchObject({ code: "NotFound" });
    await expect(build(500, {}).port.read(soon())).rejects.toMatchObject({ code: "Unreachable" });
    await expect(build(200, { nope: true }).port.read(soon())).rejects.toMatchObject({
      code: "Invalid",
    });
  });

  it("throws Unreachable when the network fails", async () => {
    const port = createTailscaleExpiry({
      name: "ts-example",
      tailnet: "-",
      apiKey: KEY,
      fetch: () => Promise.reject(new Error(`connect failed with ${KEY}`)),
    });
    const err = await port.read(soon()).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toMatchObject({ code: "Unreachable" });
    expect(String((err as Error).message)).not.toContain(KEY);
  });

  expiryContract("expiry-tailscale", async () => ({
    port: build().port,
    fixtures: {
      item: { id: "ts-example:vpn-key:laptop-example", kind: "vpn-key", subject: "laptop-example" },
      tunnel: {
        id: "ts-example:tunnel:docker-example-01",
        subject: "docker-example-01",
        online: true,
      },
    },
    unreachable: () =>
      createTailscaleExpiry({
        name: "ts-example",
        tailnet: "-",
        apiKey: KEY,
        fetch: () => Promise.reject(new Error("x")),
      }),
    forbidden: () => build(401, fixture("unauthorized.json")).port,
    cleanup: async () => undefined,
  }));
});
