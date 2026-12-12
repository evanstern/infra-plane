// Spec 049 T001: restore-drill configuration (IP_DRILL, IP_DRILL_VMID_RANGE, IP_DRILL_NODE,
// IP_DRILL_STORAGE, IP_DRILLS_FILE). The file is read through the injected reader; no host is
// contacted.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
      { subject: "vm:9001", bootTimeoutSec: 300, files: [], checks: [] },
      {
        subject: "vm:9002",
        bootTimeoutSec: 120,
        files: [{ path: "/etc/app/app.conf", sha256: "ab".repeat(32) }, { path: "/var/db/app.db" }],
        checks: [],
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
    expect(p({ subject: "node:web" })).toMatch(
      /\[0\] "node:web": subject: must be vm:<vmid> or service:<name>/,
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
    expect(problemsOf(env, read([{ subject: "vm:9001", database: [] }]))).toContain("database");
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

describe("drill declarations: in-guest checks (spec 067)", () => {
  const sub = (checks: unknown[], over: object = {}) => [
    { subject: "vm:9001", bootTimeoutSec: 120, checks, ...over },
  ];
  const problems = (checks: unknown[], over: object = {}): string =>
    problemsOf({ ...base, IP_DRILL: "fake", IP_DRILLS_FILE: FILE }, () =>
      JSON.stringify(sub(checks, over)),
    );

  it("parses the three kinds with every option, keeping order", () => {
    const checks = [
      {
        kind: "database",
        engine: "postgres",
        database: "shop",
        query: "select count(*) from orders",
        runAs: "postgres",
        rowsAtLeast: 1,
        retrySec: 60,
        timeoutSec: 10,
      },
      { kind: "http", url: "http://localhost:8080/health", status: 200, bodyMatches: "ok" },
      {
        kind: "command",
        argv: ["systemctl", "is-active", "app"],
        stdoutMatches: "^active",
        required: false,
      },
      {
        kind: "database",
        engine: "mysql",
        query: "select 1",
        secret: { env: "MYSQL_DRILL_PASSWORD" },
      },
    ];
    const cfg = withDrills(sub(checks));
    expect(cfg.drill?.declarations[0]?.checks).toEqual(checks);
  });

  it("defaults to no checks", () => {
    expect(withDrills(sub([])).drill?.declarations[0]?.checks).toEqual([]);
  });

  it("accepts 127.0.0.1 and [::1] hosts", () => {
    expect(() =>
      withDrills(
        sub([
          { kind: "http", url: "http://127.0.0.1:3000/" },
          { kind: "http", url: "https://[::1]/up" },
        ]),
      ),
    ).not.toThrow();
  });

  it("refuses an http host that is not the guest, naming subject, check and docs", () => {
    const text = problems([
      { kind: "command", argv: ["true"] },
      { kind: "http", url: "http://app.example.internal/health" },
    ]);
    expect(text).toContain('"vm:9001"');
    expect(text).toContain("checks[1] (http)");
    expect(text).toContain("localhost, 127.0.0.1 or [::1]");
    expect(text).toContain('docs/restore-drills.md, "HTTP checks"');
  });

  it("refuses credentials in a URL", () => {
    expect(problems([{ kind: "http", url: "http://user:pw@localhost/" }])).toContain(
      "must not hold a user name or password",
    );
  });

  it("refuses an unknown kind and an unknown key", () => {
    expect(problems([{ kind: "ssh" }])).toContain('kind must be "command", "http" or "database"');
    const t = problems([{ kind: "command", argv: ["true"], shell: "x" }]);
    expect(t).toContain("checks[0] (command)");
    expect(t).toContain('"Command checks"');
  });

  it("refuses a shell string for argv, an empty argv, and a bad runAs", () => {
    expect(problems([{ kind: "command", argv: "ls -l" }])).toContain("checks[0] (command)");
    expect(problems([{ kind: "command", argv: [] }])).toContain(
      "must list the program and its arguments",
    );
    expect(problems([{ kind: "command", argv: ["id"], runAs: "root; rm" }])).toContain(
      "must be a local user name",
    );
  });

  it("refuses an unknown engine, naming the engines", () => {
    const t = problems([{ kind: "database", engine: "oracle", query: "select 1" }]);
    expect(t).toContain("must be one of: postgres, mysql, sqlite");
    expect(t).toContain('"Database checks"');
  });

  it("sqlite needs a file and takes no secret; rowsAtLeast and valueMatches exclude each other", () => {
    expect(problems([{ kind: "database", engine: "sqlite", query: "select 1" }])).toContain(
      "sqlite needs the database file path",
    );
    expect(
      problems([
        { kind: "database", engine: "sqlite", database: "/x", query: "q", secret: { env: "X" } },
      ]),
    ).toContain("sqlite has no password");
    expect(
      problems([
        {
          kind: "database",
          engine: "postgres",
          query: "q",
          rowsAtLeast: 1,
          valueMatches: "^1$",
        },
      ]),
    ).toContain("choose rowsAtLeast or valueMatches");
  });

  it("refuses a secret that is not an environment variable name (a value pasted by mistake)", () => {
    const t = problems([
      { kind: "database", engine: "mysql", query: "q", secret: { env: "my pass word" } },
    ]);
    expect(t).toContain("must be an environment variable name");
    expect(t).not.toContain("my pass word");
  });

  it("refuses a bad regular expression and a retrySec above bootTimeoutSec", () => {
    expect(problems([{ kind: "http", url: "http://localhost/", bodyMatches: "(" }])).toContain(
      "must be a valid regular expression",
    );
    expect(
      problems([{ kind: "command", argv: ["true"], retrySec: 500 }], { bootTimeoutSec: 120 }),
    ).toContain("must not be above the subject's bootTimeoutSec (120)");
  });

  it("the demo declarations file loads", () => {
    const text = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../deploy/demo/drills.json"),
      "utf8",
    );
    const cfg = loadConfig(
      {
        ...base,
        IP_DRILL: "fake",
        IP_DRILL_ARCHIVE: "fake",
        IP_BACKUP_ARCHIVE_DIR: "/srv/demo/backups",
        IP_DRILLS_FILE: FILE,
      },
      () => text,
    );
    expect(cfg.drill?.declarations[0]?.checks.map((c) => c.kind)).toEqual([
      "database",
      "http",
      "command",
    ]);
  });

  it("the demo declarations file loads with the demo archive drill", () => {
    const text = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../deploy/demo/drills.json"),
      "utf8",
    );
    const cfg = loadConfig(
      {
        ...base,
        IP_DRILL: "fake",
        IP_DRILL_ARCHIVE: "fake",
        IP_BACKUP_ARCHIVE_DIR: "/srv/demo/backups",
        IP_DRILLS_FILE: FILE,
      },
      () => text,
    );
    expect(cfg.drillArchive?.declarations.map((d) => d.subject)).toEqual(["service:db"]);
  });
});
