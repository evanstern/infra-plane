import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import type { Env } from "../src/config.js";
import { type RealmIo, runRealm, starterManifest } from "../src/realm-commands.js";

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

const harness = (env: Env, fs: Record<string, string> = {}) => {
  const out: string[] = [];
  const err: string[] = [];
  const io: RealmIo = {
    env,
    read: (p) => {
      const t = fs[p];
      if (t === undefined) throw new Error("ENOENT");
      return t;
    },
    writeNew: (p, t) => {
      if (fs[p] !== undefined) throw new Error("EEXIST");
      fs[p] = t;
    },
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  };
  return { io, out, err, fs };
};

describe("realm init", () => {
  it("prints a starter manifest that parses and passes check", () => {
    const text = starterManifest();
    expect(parseYaml(text)).toMatchObject({ version: 1 });
    const h = harness({ ...base, IP_REALM_FILE: "/r.yaml" }, { "/r.yaml": text });
    expect(runRealm(["check"], h.io)).toBe(0);
    expect(h.err).toEqual([]);
    expect(parseYaml(text)).not.toHaveProperty("settings.IP_HYPERVISOR");
    expect(text).toContain("# IP_HYPERVISOR: proxmox");
    const o = harness(base);
    expect(runRealm(["init"], o.io)).toBe(0);
    expect(o.out.join("\n")).toContain("# storage:");
    expect(o.out.join("\n")).toContain("docs/storage.md");
  });

  it("writes with --out and never overwrites", () => {
    const h = harness(base);
    expect(runRealm(["init", "--out", "/n.yaml"], h.io)).toBe(0);
    expect(h.fs["/n.yaml"]).toContain("version: 1");
    h.fs["/keep.yaml"] = "mine";
    expect(runRealm(["init", "--out", "/keep.yaml"], h.io)).toBe(1);
    expect(h.fs["/keep.yaml"]).toBe("mine");
  });
});

describe("realm check", () => {
  it("prints every problem and exits 1", () => {
    const h = harness(
      { ...base, IP_REALM_FILE: "/r.yaml", IP_TIMEZONE: "Nowhere/Land" },
      {
        "/r.yaml": "version: 1\nfrobnicate: 1\nbackupSubjects:\n  defaults: { intervalHours: 0 }\n",
      },
    );
    expect(runRealm(["check"], h.io)).toBe(1);
    const all = h.err.join("\n");
    expect(all).toContain("frobnicate: unknown key");
    expect(all).toContain("backupSubjects.");
    expect(all).toContain("IP_TIMEZONE:");
  });

  it("exits 0 without a manifest", () => {
    const h = harness(base);
    expect(runRealm(["check"], h.io)).toBe(0);
  });
});

describe("realm show", () => {
  it("prints sources and no secret value", () => {
    const h = harness(
      { ...base, IP_REALM_FILE: "/r.yaml", IP_TIMEZONE: "UTC" },
      { "/r.yaml": "version: 1\nsettings:\n  IP_PORT: 9090\nbackupSkip: []\n" },
    );
    expect(runRealm(["show"], h.io)).toBe(0);
    const text = h.out.join("\n");
    expect(text).toContain("IP_PORT: 9090 (realm)");
    expect(text).toContain("IP_TIMEZONE: UTC (env (deprecated))");
    expect(text).toContain("warning: deprecated:");
    expect(text).toContain("backupSkip: realm");
    expect(text).toContain("IP_SESSION_SECRET: set");
    expect(text).toContain("IP_LLM_API_KEY: missing");
    expect(text).not.toContain("client-secret-value");
    expect(text).not.toContain("ip-db-pass");
    expect(text).not.toContain("s3cr3t");
  });
});

describe("realm migrate", () => {
  const files = {
    "/etc/subjects.json": JSON.stringify({ services: [{ name: "db" }] }),
    "/etc/policy.cedar": "// extra policy\npermit (principal, action, resource);\n",
  };
  const env: Env = {
    ...base,
    IP_TIMEZONE: "UTC",
    IP_PORT: "9090",
    IP_BACKUP_SUBJECTS_FILE: "/etc/subjects.json",
    IP_AUTHZ: "cedar",
    IP_AUTHZ_POLICY_FILE: "/etc/policy.cedar",
    IP_CATALOG_FILE: "/var/catalog.json",
    IP_PVE_CA_FILE: "/ca.pem",
    IP_LLM_API_KEY: "llm-key-value",
    IP_REALM_FILE: "/old.yaml",
  };

  it("writes the manifest to stdout and the removable variables to stderr, with no secret", () => {
    const h = harness(env, { ...files });
    expect(runRealm(["migrate"], h.io)).toBe(0);
    const manifest = parseYaml(h.out.join("\n")) as Record<string, unknown>;
    expect(manifest.version).toBe(1);
    expect(manifest.settings).toMatchObject({ IP_TIMEZONE: "UTC", IP_PORT: "9090" });
    expect(manifest.backupSubjects).toEqual({ services: [{ name: "db" }] });
    expect(manifest.authzPolicy).toContain("permit (principal, action, resource);");
    const text = h.out.join("\n");
    for (const secret of ["client-secret-value", "ip-db-pass", "s3cr3t", "llm-key-value"]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/IP_(SESSION_SECRET|DATABASE_URL|OIDC_CLIENT_SECRET|LLM_API_KEY)/);
    expect(Object.keys(manifest.settings as object)).not.toEqual(
      expect.arrayContaining(["IP_CATALOG_FILE"]),
    );
    expect(text).not.toMatch(/IP_(CATALOG_FILE|PVE_CA_FILE)/);
    expect(text).not.toMatch(/IP_REALM_FILE:/);
    const listed = h.err.filter((l) => /^ {2}IP_/.test(l)).map((l) => l.trim());
    expect(listed).toContain("IP_BACKUP_SUBJECTS_FILE");
    expect(listed).toContain("IP_PORT");
    expect(listed).toContain("IP_AUTHZ_POLICY_FILE");
    for (const kept of ["IP_CATALOG_FILE", "IP_PVE_CA_FILE", "IP_REALM_FILE", "IP_LLM_API_KEY"]) {
      expect(listed).not.toContain(kept);
    }
  });

  it("writes with --out, lists the removable variables, and never overwrites", () => {
    const h = harness(env, { ...files });
    expect(runRealm(["migrate", "--out", "/m.yaml"], h.io)).toBe(0);
    expect(h.fs["/m.yaml"]).toContain("version: 1");
    expect(h.out.join("\n")).toContain("IP_BACKUP_SUBJECTS_FILE");
    h.fs["/keep.yaml"] = "mine";
    expect(runRealm(["migrate", "--out", "/keep.yaml"], h.io)).toBe(1);
    expect(h.fs["/keep.yaml"]).toBe("mine");
  });

  it("writes nothing when a file cannot be read", () => {
    const h = harness(env, {});
    expect(runRealm(["migrate", "--out", "/m.yaml"], h.io)).toBe(1);
    expect(h.fs["/m.yaml"]).toBeUndefined();
    expect(h.err.join("\n")).toContain("IP_BACKUP_SUBJECTS_FILE: /etc/subjects.json");
  });

  it("loads the migrated manifest with the listed variables removed", () => {
    const h = harness(env, { ...files });
    expect(runRealm(["migrate", "--out", "/m.yaml"], h.io)).toBe(0);
    const listed = h.out.filter((l) => /^ {2}IP_/.test(l)).map((l) => l.trim());
    const kept = Object.fromEntries(
      Object.entries(env).filter(([k]) => !listed.includes(k) && k !== "IP_REALM_FILE"),
    );
    const again = harness({ ...kept, IP_REALM_FILE: "/m.yaml" }, h.fs);
    expect(runRealm(["check"], again.io)).toBe(0);
    expect(again.err).toEqual([]);
  });
});

describe("realm clash", () => {
  it("check reports a variable that the manifest also sets", () => {
    const h = harness(
      { ...base, IP_REALM_FILE: "/r.yaml", IP_PORT: "1" },
      { "/r.yaml": "version: 1\nsettings:\n  IP_PORT: 9090\n" },
    );
    expect(runRealm(["check"], h.io)).toBe(1);
    expect(h.err.join("\n")).toContain(
      "IP_PORT is set and IP_REALM_FILE: /r.yaml: settings.IP_PORT is present; remove one",
    );
  });
});

describe("realm usage", () => {
  it("exits 2 on an unknown command", () => {
    const h = harness(base);
    expect(runRealm(["nope"], h.io)).toBe(2);
  });
});
