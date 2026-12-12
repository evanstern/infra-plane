// Spec 060 T013: storage configuration (IP_STORAGE_FILE, IP_STORAGE) and its wiring into the
// storage service, the health report, the gate, the Q&A sources and the operations. The file is
// read through the injected reader; no NAS or host is ever contacted.
import { createAuditService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { buildDomainServices } from "../src/app.js";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildQaPorts } from "../src/qa-wiring.js";
import { buildStorage, seedDemoCapacityHistory } from "../src/storage-wiring.js";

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
const FILE = "/etc/infra-plane/storage.json";
const creds: Env = {
  IP_TEST_NAS_USER: "nas-user-value",
  IP_TEST_NAS_PASS: "nas-pass-value",
  IP_TEST_KEY_FILE: "/run/secrets/key-path-value",
};
const instance = {
  name: "nas-a",
  kind: "synology",
  url: "https://nas.example.internal:5001",
  userEnv: "IP_TEST_NAS_USER",
  passwordEnv: "IP_TEST_NAS_PASS",
};
const probe = {
  name: "ssh",
  kind: "ssh",
  user: "infra-plane",
  keyFileEnv: "IP_TEST_KEY_FILE",
  knownHostsFile: "/run/secrets/known_hosts",
};
const mount = {
  host: "app-01.example.internal",
  vm: 101,
  mountPoint: "/mnt/media",
  share: "nas-a/media",
  mode: "ro",
  probe: "ssh",
};
const good = { instances: [instance], probes: [probe], mounts: [mount] };

const withFile = (file: unknown, env: Env = creds) =>
  loadConfig({ ...base, IP_STORAGE_FILE: FILE, ...env }, () => JSON.stringify(file));
const problemsOf = (file: unknown, env: Env = creds): string => {
  try {
    withFile(file, env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("storage configuration", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).storage).toBeNull();
  });

  it("parses a file with defaults; the config holds variable names, never credentials", () => {
    const c = withFile(good);
    expect(c.storage?.source).toBe("file");
    if (c.storage?.source !== "file") throw new Error("unreachable");
    expect(c.storage.settings.sampling).toEqual({ every: "1h", keepDays: 400 });
    expect(c.storage.settings.forecast.horizonDays).toBe(90);
    expect(c.storage.settings.mounts[0]?.share).toBe("nas-a/media");
    const text = JSON.stringify(c);
    for (const v of Object.values(creds)) expect(text).not.toContain(v);
  });

  it("refuses an unset credential variable by its name only", () => {
    const p = problemsOf(good, { IP_TEST_NAS_USER: "x", IP_TEST_KEY_FILE: "/k" });
    expect(p).toContain("passwordEnv IP_TEST_NAS_PASS is not set");
    expect(p).not.toContain("nas-pass-value");
    expect(problemsOf(good, { IP_TEST_NAS_USER: "x", IP_TEST_NAS_PASS: "y" })).toContain(
      "keyFileEnv IP_TEST_KEY_FILE is not set",
    );
  });

  it("refuses bad files with the file and the rule", () => {
    expect(problemsOf({ ...good, instances: [] })).toContain("must list at least one instance");
    expect(problemsOf({ ...good, instances: [instance, instance] })).toContain(
      "duplicate instance name",
    );
    expect(problemsOf({ ...good, mounts: [{ ...mount, probe: "nope" }] })).toContain(
      'probe "nope" is not a listed probe',
    );
    expect(problemsOf({ ...good, mounts: [{ ...mount, share: "nas-z/media" }] })).toContain(
      "names no listed instance",
    );
    expect(problemsOf({ ...good, mounts: [{ ...mount, mountPoint: "/mnt/../etc" }] })).toContain(
      FILE,
    );
    expect(problemsOf({ ...good, instances: [{ ...instance, kind: "fake" }] })).toContain(
      "only for the demo",
    );
    expect(problemsOf({ ...good, instances: [{ name: "nas-a", kind: "synology" }] })).toContain(
      "url is required",
    );
    expect(() => loadConfig({ ...base, IP_STORAGE_FILE: FILE }, () => "not json")).toThrow(
      /is not valid JSON/,
    );
  });

  it("IP_STORAGE=fake is demo only and excludes the file", () => {
    expect(loadConfig({ ...base, IP_STORAGE: "fake" }).storage).toEqual({ source: "fake" });
    expect(() => loadConfig({ ...base, IP_STORAGE: "fake", NODE_ENV: "production" })).toThrow(
      /IP_STORAGE: fake is not allowed/,
    );
    expect(() =>
      loadConfig({ ...base, IP_STORAGE: "fake", IP_STORAGE_FILE: FILE }, () => "{}"),
    ).toThrow(/not allowed together/);
  });
});

describe("storage configuration, kind proxmox (spec 108)", () => {
  const pve: Env = {
    IP_HYPERVISOR: "proxmox",
    IP_PVE_URL: "https://pve.example.internal:8006",
    IP_PVE_TOKEN_ID: "infra-plane@pve!ro",
    IP_PVE_TOKEN_SECRET: "00000000-0000-4000-8000-000000000000",
  };
  const pools = { name: "pve-pools", kind: "proxmox" };
  const withPve = (file: unknown, env: Env = pve) =>
    loadConfig({ ...base, ...env, IP_STORAGE_FILE: FILE }, () => JSON.stringify(file));
  const pveProblems = (file: unknown, env: Env = pve): string => {
    try {
      withPve(file, env);
    } catch (err) {
      if (err instanceof ConfigError) return err.problems.join("\n");
      throw err;
    }
    throw new Error("expected ConfigError");
  };

  it("accepts an instance with a name and the kind only, next to a Synology one", () => {
    const c = withPve({ instances: [pools, instance] }, { ...pve, ...creds });
    if (c.storage?.source !== "file") throw new Error("unreachable");
    expect(c.storage.settings.instances.map((i) => i.kind)).toEqual(["proxmox", "synology"]);
  });

  it("refuses url, credentials, a CA file and shares on this kind", () => {
    for (const extra of [
      { url: "https://pve.example.internal:8006" },
      { userEnv: "IP_TEST_NAS_USER" },
      { passwordEnv: "IP_TEST_NAS_PASS" },
      { caFile: "/etc/ca.pem" },
      { shares: [{ name: "media" }] },
    ]) {
      const p = pveProblems({ instances: [{ ...pools, ...extra }] }, { ...pve, ...creds });
      expect(p).toContain(`instances[0] "pve-pools": `);
      expect(p).toContain(`${Object.keys(extra)[0]} is not allowed for kind proxmox`);
    }
  });

  it("refuses the kind when the hypervisor is not Proxmox, naming the doc page", () => {
    const p = problemsOf({ instances: [pools] });
    expect(p).toContain("kind proxmox needs IP_HYPERVISOR=proxmox");
    expect(p).toContain("docs/storage.md");
  });
});

describe("storage wiring", () => {
  const clock = () => new Date();
  const store = createMemoryStore();

  it("builds nothing without configuration", () => {
    expect(buildStorage(loadConfig(base), { clock, store })).toBeNull();
  });

  it("builds the demo: two instances, one probe, the demo mounts", async () => {
    const built = buildStorage(loadConfig({ ...base, IP_STORAGE: "fake" }), { clock, store });
    expect(built?.fakes.storage.map((s) => s.instance)).toEqual(["nas-a", "nas-b"]);
    expect(built?.fakes.probes).toHaveLength(1);
    await built?.service.refreshNow();
    expect(built?.service.instances().map((i) => i.name)).toEqual(["nas-a", "nas-b"]);
    expect((await built?.service.shares())?.length).toBe(5);
  });

  it("builds the real adapters from a file without contacting them", () => {
    const built = buildStorage(withFile(good), {
      clock,
      store,
      env: creds,
      readFile: () => "pem",
    });
    expect(built?.service.instances()[0]).toMatchObject({ name: "nas-a", kind: "synology" });
    expect(built?.service.probes()[0]).toMatchObject({ name: "ssh", kind: "ssh", mounts: 1 });
  });

  it("builds a Proxmox pools instance from the hypervisor settings without contacting it", () => {
    const env: Env = {
      IP_HYPERVISOR: "proxmox",
      IP_PVE_URL: "https://pve.example.internal:8006",
      IP_PVE_TOKEN_ID: "infra-plane@pve!ro",
      IP_PVE_TOKEN_SECRET: "00000000-0000-4000-8000-000000000000",
    };
    const config = loadConfig({ ...base, ...env, IP_STORAGE_FILE: FILE }, () =>
      JSON.stringify({ instances: [{ name: "pve-pools", kind: "proxmox" }] }),
    );
    const built = buildStorage(config, { clock, store, env: {}, readFile: () => "pem" });
    expect(built?.service.instances()[0]).toMatchObject({
      name: "pve-pools",
      kind: "proxmox",
      capabilities: { volumes: true, shares: false, quotas: false },
    });
  });

  it("refuses an unset variable by name when building", () => {
    expect(() => buildStorage(withFile(good), { clock, store, env: {} })).toThrow(
      /IP_TEST_NAS_USER is not set/,
    );
  });

  it("seeds 60 days of history once per bucket", async () => {
    const s = createMemoryStore();
    const now = new Date("2026-06-01T00:00:00Z");
    const first = await seedDemoCapacityHistory(s, now);
    expect(first).toBeGreaterThan(1000);
    expect(await seedDemoCapacityHistory(s, now)).toBe(0);
  });

  it("joins health, the gate, the operations and the Q&A sources", async () => {
    const st = createMemoryStore();
    const hv = createFakeHypervisor();
    const config = loadConfig({ ...base, IP_STORAGE: "fake" });
    const d = buildDomainServices({
      config,
      store: st,
      hypervisor: hv,
      audit: createAuditService(st, clock),
      clock,
    });
    expect(d.storage).not.toBeNull();
    expect(d.health).not.toBeNull();
    await d.storage?.refreshNow();
    await d.health?.refreshNow();
    const report = d.health?.report();
    expect(report?.sources.map((s) => s.name)).toContain("storage");
    expect(report?.checks.some((c) => c.entity === "share:nas-a/media")).toBe(true);
    const ports = buildQaPorts(
      config,
      hv,
      undefined,
      undefined,
      undefined,
      d.health ?? undefined,
      d.storage ?? undefined,
    );
    expect(ports.sources.map((s) => s.name)).toContain("storage");
    const plan = await d.gate.planChange(
      { kind: "operator", id: "op", name: "Op", via: "ui" } as never,
      {
        action: "storage.remount",
        params: {
          host: "web-01.example.internal",
          mountPoint: "/mnt/media",
          share: "nas-a/media",
        },
      },
    );
    expect(plan.action).toBe("storage.remount");
  });
});
