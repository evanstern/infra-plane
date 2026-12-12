// Spec 064 T001: IP_HYGIENE=ssh with no file, a hosts file still implying ssh, IP_HYGIENE=fake making
// host access read-only, and the host ports over the app's records: a change applies on the next
// collect with no rebuild, a missing key fails only its host, and no key value is ever surfaced.
import { randomBytes } from "node:crypto";
import type { HostAccessFields } from "@infra-plane/contracts";
import { GateError, isHostFactsError } from "@infra-plane/core";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildHostPorts } from "../src/host-wiring.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};
const NOW = new Date("2026-12-12T12:00:00.000Z");
const clock = () => NOW;
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const KEY_SENTINEL = [
  ["-----BEGIN", "OPENSSH PRIVATE KEY-----"].join(" "),
  randomBytes(24).toString("base64"),
  ["-----END", "OPENSSH PRIVATE KEY-----"].join(" "),
].join("\n");
const LINE = `vm-5.example.internal ssh-ed25519 ${"D".repeat(43)}`;
const FILE_HOSTS = JSON.stringify([
  {
    entity: "vm:9001",
    address: "vm-1.example.internal",
    user: "ip-hygiene",
    identityEnv: "IP_KEY_HYGIENE",
    knownHostsPath: "/etc/infra-plane/known_hosts",
  },
]);

describe("IP_HYGIENE=ssh", () => {
  it("turns on ssh with no file", () => {
    expect(loadConfig({ ...base, IP_HYGIENE: "ssh" }).hygiene).toEqual({ source: "ssh" });
  });

  it("a hosts file still implies ssh, alone or beside IP_HYGIENE=ssh", () => {
    const env = { ...base, IP_HYGIENE_HOSTS_FILE: "/h.json", IP_KEY_HYGIENE: KEY_SENTINEL };
    expect(loadConfig(env, () => FILE_HOSTS).hygiene?.source).toBe("file");
    expect(loadConfig({ ...env, IP_HYGIENE: "ssh" }, () => FILE_HOSTS).hygiene?.source).toBe(
      "file",
    );
  });

  it("a file host whose key variable is missing still stops start-up, naming the variable only", () => {
    try {
      loadConfig(
        { ...base, IP_HYGIENE: "ssh", IP_HYGIENE_HOSTS_FILE: "/h.json" },
        () => FILE_HOSTS,
      );
      throw new Error("expected ConfigError");
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      expect((err as ConfigError).problems.join("\n")).toContain("IP_KEY_HYGIENE is not set");
    }
  });

  it("fake together with a file is still refused; anything else is not accepted", () => {
    expect(() =>
      loadConfig({ ...base, IP_HYGIENE: "fake", IP_HYGIENE_HOSTS_FILE: "/h.json" }, () => "[]"),
    ).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, IP_HYGIENE: "telnet" })).toThrow(ConfigError);
  });
});

describe("host ports under IP_HYGIENE=fake", () => {
  it("make host access read-only: writes are refused with a clear message", async () => {
    const ports = buildHostPorts(loadConfig({ ...base, IP_HYGIENE: "fake" }), { clock });
    expect(ports?.hostAccess.readOnly).toBe(true);
    const err = await ports?.hostAccess.set(operator, "vm:9001", {}, null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GateError);
    expect(err).toMatchObject({ code: "host_access.read_only" });
    expect((err as Error).message).toContain("read-only");
  });
});

describe("host ports over the app's records", () => {
  const ssh = (env: Env) => {
    const store = createMemoryStore();
    const ports = buildHostPorts(loadConfig({ ...base, IP_HYGIENE: "ssh" }), {
      clock,
      store,
      env,
    });
    if (!ports) throw new Error("expected ports");
    return ports;
  };
  const host: HostAccessFields = {
    address: "vm-5.example.internal",
    hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" } },
    patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } },
    knownHosts: [LINE],
  };

  it("starts with no hosts; a host added in the app is a target of both ports at once", async () => {
    const ports = ssh({ IP_KEY_HYGIENE: KEY_SENTINEL, IP_KEY_PATCH: KEY_SENTINEL });
    await ports.facts.refresh?.();
    expect(ports.facts.targets()).toEqual([]);
    await ports.hostAccess.set(operator, "vm:9005", host, null);
    await ports.facts.refresh?.();
    await ports.actions.refresh?.();
    expect(ports.facts.targets()).toEqual([{ entity: "vm:9005" }]);
    expect(ports.actions.targets()).toEqual([{ entity: "vm:9005" }]);
    // Both ports and the host access service see one set of targets.
    expect((await ports.hostAccess.targets()).map((t) => t.entity)).toEqual(["vm:9005"]);
    await ports.hostAccess.disable(operator, "vm:9005");
    await ports.facts.refresh?.();
    await ports.actions.refresh?.();
    expect(ports.facts.targets()).toEqual([]);
    expect(ports.actions.targets()).toEqual([]);
  });

  it("an app host without a patch account is a facts target only", async () => {
    const ports = ssh({ IP_KEY_HYGIENE: KEY_SENTINEL });
    await ports.hostAccess.set(
      operator,
      "vm:9005",
      { address: host.address, hygiene: host.hygiene, knownHosts: host.knownHosts },
      null,
    );
    await ports.facts.refresh?.();
    await ports.actions.refresh?.();
    expect(ports.facts.targets()).toEqual([{ entity: "vm:9005" }]);
    expect(ports.actions.targets()).toEqual([]);
  });

  it("a missing key fails that host with key-not-available, before any connection, and leaks nothing", async () => {
    const ports = ssh({ IP_KEY_HYGIENE: KEY_SENTINEL });
    await ports.hostAccess.set(operator, "vm:9005", host, null);
    const list = await ports.hostAccess.list();
    expect(list.hosts[0]?.status).toBe("key-not-available:IP_KEY_PATCH");
    // The patch key is unset, so a patch is refused with those words.
    const err = await ports.actions
      .patch({ entity: "vm:9005" }, { scope: "all" }, new Date(NOW.getTime() + 60_000))
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ word: "unauthorized", message: "key not available: IP_KEY_PATCH" });
    const text = JSON.stringify([list, (err as Error).message]);
    expect(text).not.toContain(KEY_SENTINEL);
    expect(text).not.toContain("BEGIN");
  });

  it("an unset hygiene key fails the collect of that host only", async () => {
    const ports = ssh({});
    await ports.hostAccess.set(operator, "vm:9005", host, null);
    const err = await ports.facts
      .collect({ entity: "vm:9005" }, new Date(NOW.getTime() + 60_000))
      .catch((e: unknown) => e);
    expect(isHostFactsError(err, "unauthorized")).toBe(true);
    expect((err as Error).message).toBe("key not available: IP_KEY_HYGIENE");
  });
});
