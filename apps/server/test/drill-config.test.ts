// Spec 049 T001: restore-drill configuration (IP_DRILL, IP_DRILL_VMID_RANGE, IP_DRILL_NODE,
// IP_DRILL_STORAGE, IP_DRILLS_FILE). The file is read through the injected reader; no host is
// contacted.
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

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
const pve: Env = {
  ...base,
  IP_HYPERVISOR: "proxmox",
  IP_PVE_URL: "https://pve.example.internal:8006",
  IP_PVE_TOKEN_ID: "infra-plane@pve!ci",
  IP_PVE_TOKEN_SECRET: "00000000-0000-4000-8000-000000000000",
};
const proxmox: Env = {
  ...pve,
  IP_DRILL: "proxmox",
  IP_DRILL_VMID_RANGE: "9900-9949",
  IP_DRILL_NODE: "node-a",
  IP_DRILL_STORAGE: "scratch",
};
const FILE = "/etc/infra-plane/drills.json";

const problemsOf = (env: Env, read: (p: string) => string = () => "[]"): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};
const withDrills = (decl: unknown, env: Env = { ...base, IP_DRILL: "fake" }) =>
  loadConfig({ ...env, IP_DRILLS_FILE: FILE }, () => JSON.stringify(decl));

describe("drill configuration", () => {
  it("is absent when IP_DRILL is unset", () => {
    expect(loadConfig(base).drill).toBeNull();
  });

  it("IP_DRILL=fake selects the demo, with no declarations", () => {
    expect(loadConfig({ ...base, IP_DRILL: "fake" }).drill).toEqual({
      source: "fake",
      declarationsFile: null,
      declarations: [],
    });
  });

  it("refuses fake in production, like IP_HYGIENE=fake", () => {
    expect(problemsOf({ ...base, IP_DRILL: "fake", NODE_ENV: "production" })).toContain(
      "IP_DRILL: fake is not allowed when NODE_ENV=production",
    );
  });

  it("refuses an unknown kind", () => {
    expect(problemsOf({ ...base, IP_DRILL: "ssh" })).toContain('must be "fake" or "proxmox"');
  });

  it("parses the proxmox settings and the range", () => {
    expect(loadConfig(proxmox).drill).toEqual({
      source: "proxmox",
      vmidRange: { from: 9900, to: 9949 },
      node: "node-a",
      storage: "scratch",
      pool: null,
      memoryMib: null,
      restoreTimeoutMin: 120,
      declarationsFile: null,
      declarations: [],
    });
    expect(loadConfig({ ...proxmox, NODE_ENV: "production" }).drill?.source).toBe("proxmox");
  });

  it("requires the range, node and storage for proxmox, naming each", () => {
    const p = problemsOf({ ...pve, IP_DRILL: "proxmox" });
    expect(p).toContain("IP_DRILL_VMID_RANGE: is required when IP_DRILL=proxmox");
    expect(p).toContain("IP_DRILL_NODE: is required when IP_DRILL=proxmox");
    expect(p).toContain("IP_DRILL_STORAGE: is required when IP_DRILL=proxmox");
  });

  it("needs the proxmox hypervisor connection", () => {
    expect(problemsOf({ ...proxmox, IP_HYPERVISOR: "fake" })).toContain(
      "IP_DRILL: proxmox needs IP_HYPERVISOR=proxmox",
    );
  });

  it.each([
    ["9900", "range of VM ids"],
    ["9900-", "range of VM ids"],
    ["a-b", "range of VM ids"],
    ["9949-9900", "first id must not be above the last"],
    ["50-60", "from 100 to 999999999"],
    ["100-1000000000", "from 100 to 999999999"],
    ["9000-10000", "at most 1000 ids"],
  ])("refuses the range %s", (range, rule) => {
    expect(problemsOf({ ...proxmox, IP_DRILL_VMID_RANGE: range })).toContain(rule);
  });

  it("accepts a one-id range and the largest range", () => {
    expect(loadConfig({ ...proxmox, IP_DRILL_VMID_RANGE: "9900-9900" }).drill).toMatchObject({
      vmidRange: { from: 9900, to: 9900 },
    });
    expect(loadConfig({ ...proxmox, IP_DRILL_VMID_RANGE: "9000-9999" }).drill).toMatchObject({
      source: "proxmox",
    });
  });

  it("refuses the proxmox variables with the fake adapter, and any drill variable without IP_DRILL", () => {
    expect(problemsOf({ ...base, IP_DRILL: "fake", IP_DRILL_NODE: "node-a" })).toContain(
      "IP_DRILL_NODE: is only used with IP_DRILL=proxmox",
    );
    expect(problemsOf({ ...base, IP_DRILL_NODE: "node-a" })).toContain(
      "IP_DRILL_NODE: is only used with IP_DRILL",
    );
    expect(problemsOf({ ...base, IP_DRILLS_FILE: FILE })).toContain(
      "IP_DRILLS_FILE: is only used with IP_DRILL",
    );
  });
});

describe("drill declarations file", () => {
  it("parses a declaration, defaulting the boot timeout to 300 and files to none", () => {
    const c = withDrills([
      { subject: "vm:9001" },
      {
        subject: "vm:9002",
        bootTimeoutSec: 120,
        files: [{ path: "/etc/app/app.conf", sha256: "AB".repeat(32) }, { path: "/var/db/app.db" }],
      },
    ]);
    expect(c.drill?.declarationsFile).toBe(FILE);
    expect(c.drill?.declarations).toEqual([
      { subject: "vm:9001", bootTimeoutSec: 300, files: [] },
      {
        subject: "vm:9002",
        bootTimeoutSec: 120,
        files: [{ path: "/etc/app/app.conf", sha256: "ab".repeat(32) }, { path: "/var/db/app.db" }],
      },
    ]);
  });

  it("works with the proxmox adapter and an empty list", () => {
    expect(withDrills([], proxmox).drill?.declarations).toEqual([]);
  });

  it("refuses a bad subject, timeout, path and checksum, by entry", () => {
    const p = (entry: unknown) =>
      problemsOf({ ...base, IP_DRILL: "fake", IP_DRILLS_FILE: FILE }, () =>
        JSON.stringify([entry]),
      );
    expect(p({ subject: "service:web" })).toMatch(
      /\[0\] "service:web": subject: must be vm:<vmid>/,
    );
    expect(p({ subject: "vm:0" })).toContain("subject");
    expect(p({ subject: "vm:9001", bootTimeoutSec: 1 })).toContain("bootTimeoutSec");
    expect(p({ subject: "vm:9001", bootTimeoutSec: "300" })).toContain("bootTimeoutSec");
    expect(p({ subject: "vm:9001", files: [{ path: "" }] })).toContain("files.0.path");
    expect(p({ subject: "vm:9001", files: [{ path: "/a\nb" }] })).toContain("control characters");
    expect(p({ subject: "vm:9001", files: [{ path: "/a", sha256: "xyz" }] })).toContain(
      "64 hexadecimal characters",
    );
  });

  it("refuses unknown keys and duplicate subjects", () => {
    const read = (v: unknown) => () => JSON.stringify(v);
    const env = { ...base, IP_DRILL: "fake", IP_DRILLS_FILE: FILE };
    expect(problemsOf(env, read([{ subject: "vm:9001", checks: [] }]))).toContain("checks");
    expect(problemsOf(env, read([{ subject: "vm:9001" }, { subject: "vm:9001" }]))).toContain(
      '[1] "vm:9001": duplicate subject',
    );
  });

  it("refuses a file that is not an array, not JSON or unreadable", () => {
    const env = { ...base, IP_DRILL: "fake", IP_DRILLS_FILE: FILE };
    expect(problemsOf(env, () => "{}")).toContain(FILE);
    expect(() => loadConfig(env, () => "{nope")).toThrow(/not valid JSON/);
    expect(() =>
      loadConfig(env, () => {
        throw new Error("EACCES");
      }),
    ).toThrow(/cannot be read/);
  });

  it("reads the pool, the memory limit and the restore budget (spec 080)", () => {
    expect(loadConfig(proxmox).drill).toMatchObject({
      pool: null,
      memoryMib: null,
      restoreTimeoutMin: 120,
    });
    expect(
      loadConfig({
        ...proxmox,
        IP_DRILL_POOL: "drill-pool.1",
        IP_DRILL_MEMORY_MIB: "4096",
        IP_DRILL_RESTORE_TIMEOUT_MIN: "180",
      }).drill,
    ).toMatchObject({ pool: "drill-pool.1", memoryMib: 4096, restoreTimeoutMin: 180 });
  });

  it.each([
    ["IP_DRILL_POOL", "bad pool"],
    ["IP_DRILL_POOL", "-lead"],
    ["IP_DRILL_MEMORY_MIB", "511"],
    ["IP_DRILL_MEMORY_MIB", "1048577"],
    ["IP_DRILL_MEMORY_MIB", "4g"],
    ["IP_DRILL_RESTORE_TIMEOUT_MIN", "4"],
    ["IP_DRILL_RESTORE_TIMEOUT_MIN", "1441"],
    ["IP_DRILL_RESTORE_TIMEOUT_MIN", "1.5"],
  ])("refuses %s=%s and names the variable", (name, value) => {
    expect(problemsOf({ ...proxmox, [name]: value })).toContain(`${name}: `);
  });

  it("refuses the three settings with the fake adapter and without IP_DRILL", () => {
    for (const [name, value] of [
      ["IP_DRILL_POOL", "drills"],
      ["IP_DRILL_MEMORY_MIB", "4096"],
      ["IP_DRILL_RESTORE_TIMEOUT_MIN", "60"],
    ] as const) {
      expect(problemsOf({ ...base, IP_DRILL: "fake", [name]: value })).toContain(
        `${name}: is only used with IP_DRILL=proxmox`,
      );
      expect(problemsOf({ ...base, [name]: value })).toContain(
        `${name}: is only used with IP_DRILL`,
      );
    }
  });
});
