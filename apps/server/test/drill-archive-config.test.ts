// Spec 082 T001: archive drill configuration (IP_DRILL_ARCHIVE, _HOST, _BASE, _MAX_GB), service
// subjects in IP_DRILLS_FILE, and the `drill` account of the hygiene hosts file. Every refusal
// names the variable and the docs section.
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
  IP_BACKUP_ARCHIVE_DIR: "/srv/archives",
};
const ssh: Env = {
  ...base,
  IP_HYGIENE: "ssh",
  IP_DRILL_ARCHIVE: "ssh",
  IP_DRILL_ARCHIVE_HOST: "vm:9001",
  IP_DRILL_ARCHIVE_BASE: "/var/tmp/infra-plane-drills",
};
const FILE = "/etc/infra-plane/drills.json";
const DOCS = 'docs/restore-drills.md, "Archive drills"';

const problemsOf = (env: Env, read: (p: string) => string = () => "[]"): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_DRILL_ARCHIVE", () => {
  it("is absent when unset, and the VM drill config is untouched", () => {
    const c = loadConfig({ ...base, IP_DRILL: "fake" });
    expect(c.drillArchive).toBeNull();
    expect(c.drill?.source).toBe("fake");
  });

  it("fake needs nothing else, defaults the limit to 50 GB, and works without IP_DRILL", () => {
    const c = loadConfig({ ...base, IP_DRILL_ARCHIVE: "fake" });
    expect(c.drill).toBeNull();
    expect(c.drillArchive).toEqual({
      source: "fake",
      maxGb: 50,
      declarationsFile: null,
      declarations: [],
    });
  });

  it("fake is refused in production, and unknown kinds are refused", () => {
    expect(problemsOf({ ...base, IP_DRILL_ARCHIVE: "fake", NODE_ENV: "production" })).toContain(
      "IP_DRILL_ARCHIVE: fake is not allowed when NODE_ENV=production",
    );
    expect(problemsOf({ ...base, IP_DRILL_ARCHIVE: "restic" })).toContain(
      'must be "fake" or "ssh"',
    );
  });

  it("ssh parses the host, the base and the limit", () => {
    expect(loadConfig({ ...ssh, IP_DRILL_ARCHIVE_MAX_GB: "120" }).drillArchive).toEqual({
      source: "ssh",
      host: "vm:9001",
      base: "/var/tmp/infra-plane-drills",
      maxGb: 120,
      declarationsFile: null,
      declarations: [],
    });
  });

  it("ssh needs the host and the base, naming each and the docs section", () => {
    const p = problemsOf({ ...base, IP_HYGIENE: "ssh", IP_DRILL_ARCHIVE: "ssh" });
    expect(p).toContain("IP_DRILL_ARCHIVE_HOST: is required when IP_DRILL_ARCHIVE=ssh");
    expect(p).toContain("IP_DRILL_ARCHIVE_BASE: is required when IP_DRILL_ARCHIVE=ssh");
    expect(p).toContain(DOCS);
  });

  it.each([
    ["/", "must not be /"],
    ["/srv", "at least two"],
    ["drills/x", "absolute"],
    ["/srv/../etc", ".."],
    ["/srv/dri lls", "characters"],
  ])("refuses the base %s", (b, rule) => {
    const p = problemsOf({ ...ssh, IP_DRILL_ARCHIVE_BASE: b });
    expect(p).toContain("IP_DRILL_ARCHIVE_BASE:");
    expect(p).toContain(rule);
    expect(p).toContain(DOCS);
  });

  it("refuses a host that is not an entity, and a limit that is not a whole number of GB", () => {
    expect(problemsOf({ ...ssh, IP_DRILL_ARCHIVE_HOST: "drill.example.internal" })).toContain(
      "IP_DRILL_ARCHIVE_HOST: must be vm:<vmid> or node:<name>",
    );
    for (const v of ["0", "-1", "1.5", "lots", "100001"]) {
      expect(problemsOf({ ...ssh, IP_DRILL_ARCHIVE_MAX_GB: v })).toContain(
        "IP_DRILL_ARCHIVE_MAX_GB:",
      );
    }
  });

  it("ssh needs host access (IP_HYGIENE) and the archive backup source", () => {
    expect(problemsOf({ ...ssh, IP_HYGIENE: undefined })).toContain(
      "IP_DRILL_ARCHIVE: ssh needs IP_HYGIENE=ssh or IP_HYGIENE_HOSTS_FILE",
    );
    expect(problemsOf({ ...ssh, IP_BACKUP_ARCHIVE_DIR: undefined })).toContain(
      "IP_DRILL_ARCHIVE: needs IP_BACKUP_ARCHIVE_DIR",
    );
  });

  it("refuses the settings without IP_DRILL_ARCHIVE, and the ssh ones with fake", () => {
    expect(problemsOf({ ...base, IP_DRILL_ARCHIVE_BASE: "/srv/drills" })).toContain(
      "IP_DRILL_ARCHIVE_BASE: is only used with IP_DRILL_ARCHIVE",
    );
    expect(
      problemsOf({ ...base, IP_DRILL_ARCHIVE: "fake", IP_DRILL_ARCHIVE_HOST: "vm:9001" }),
    ).toContain("IP_DRILL_ARCHIVE_HOST: is only used with IP_DRILL_ARCHIVE=ssh");
  });
});

describe("service subjects in IP_DRILLS_FILE", () => {
  const env: Env = { ...base, IP_DRILL: "fake", IP_DRILL_ARCHIVE: "fake", IP_DRILLS_FILE: FILE };
  const load = (decl: unknown, e: Env = env) => loadConfig(e, () => JSON.stringify(decl));
  const problems = (decl: unknown, e: Env = env) => problemsOf(e, () => JSON.stringify(decl));

  it("splits declarations by kind: vm to the VM adapter, service to the archive adapter", () => {
    const c = load([
      { subject: "vm:9001" },
      {
        subject: "service:photos",
        files: [{ path: "/data/db.sqlite" }],
        checks: [{ kind: "command", argv: ["ls", "data"] }],
      },
    ]);
    expect(c.drill?.declarations.map((d) => d.subject)).toEqual(["vm:9001"]);
    expect(c.drillArchive?.declarations).toEqual([
      {
        subject: "service:photos",
        bootTimeoutSec: 300,
        files: [{ path: "/data/db.sqlite" }],
        checks: [{ kind: "command", argv: ["ls", "data"] }],
      },
    ]);
  });

  it("works with the archive adapter alone", () => {
    const c = load([{ subject: "service:photos" }], {
      ...base,
      IP_DRILL_ARCHIVE: "fake",
      IP_DRILLS_FILE: FILE,
    });
    expect(c.drill).toBeNull();
    expect(c.drillArchive?.declarations).toHaveLength(1);
  });

  it("refuses the other check kinds for a service, naming the subject, the check and the docs", () => {
    for (const kind of ["http", "database"]) {
      const check =
        kind === "http"
          ? { kind, url: "http://localhost:8080/health" }
          : { kind, engine: "postgres", query: "select 1" };
      const p = problems([{ subject: "service:photos", checks: [check] }]);
      expect(p).toContain(`[0] "service:photos": checks[0] (${kind}): `);
      expect(p).toContain("not supported for an archive drill");
      expect(p).toContain(DOCS);
    }
    for (const kind of ["boot", "agent"]) {
      expect(problems([{ subject: "service:photos", checks: [{ kind }] }])).toContain("checks[0]");
    }
  });

  it("refuses runAs on a command check for a service", () => {
    const p = problems([
      { subject: "service:photos", checks: [{ kind: "command", argv: ["ls"], runAs: "root" }] },
    ]);
    expect(p).toContain("runAs");
    expect(p).toContain(DOCS);
  });

  it("refuses a service name that is not a plain name", () => {
    expect(problems([{ subject: "service:../x" }])).toContain("service:<name>");
  });

  it("refuses a subject whose adapter is not configured, naming the variable", () => {
    expect(
      problems([{ subject: "service:photos" }], {
        ...base,
        IP_DRILL: "fake",
        IP_DRILLS_FILE: FILE,
      }),
    ).toContain('[0] "service:photos": needs IP_DRILL_ARCHIVE');
    expect(
      problems([{ subject: "vm:9001" }], {
        ...base,
        IP_DRILL_ARCHIVE: "fake",
        IP_DRILLS_FILE: FILE,
      }),
    ).toContain('[0] "vm:9001": needs IP_DRILL');
  });

  it("refuses the file without either adapter", () => {
    expect(problemsOf({ ...base, IP_DRILLS_FILE: FILE })).toContain(
      "IP_DRILLS_FILE: is only used with IP_DRILL or IP_DRILL_ARCHIVE",
    );
  });
});

describe("the drill account of the hosts file", () => {
  const KEY = "IP_TEST_DRILL_KEY";
  const target = {
    entity: "vm:9001",
    address: "host-a.example.internal",
    user: "svc-hygiene",
    identityEnv: "IP_TEST_HYGIENE_KEY",
    knownHostsPath: "/etc/infra-plane/hygiene-known-hosts",
  };
  const env: Env = {
    ...base,
    IP_HYGIENE_HOSTS_FILE: "/etc/infra-plane/hosts.json",
    IP_TEST_HYGIENE_KEY: "k",
    [KEY]: "k2",
  };
  const load = (hosts: unknown, e: Env = env) => loadConfig(e, () => JSON.stringify(hosts));
  const drill = { user: "ip-drill", identityEnv: KEY };

  it("parses drill: {user, identityEnv}, like patch", () => {
    const c = load([{ ...target, drill }]);
    if (c.hygiene?.source !== "file") throw new Error("unreachable");
    expect(c.hygiene.targets[0]?.drill).toEqual(drill);
  });

  it("an unset variable stops start-up and names it, never a value", () => {
    const p = problemsOf({ ...env, [KEY]: "" }, () => JSON.stringify([{ ...target, drill }]));
    expect(p).toContain(`[0] "vm:9001": drill.identityEnv ${KEY} is not set`);
  });

  it("refuses a half account and an unknown key", () => {
    const run = (d: unknown) => problemsOf(env, () => JSON.stringify([{ ...target, drill: d }]));
    expect(run({ identityEnv: KEY })).toContain("drill");
    expect(run({ ...drill, privateKey: "x" })).toContain("drill");
  });
});
