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
    expect(text).toContain("IP_TIMEZONE: UTC (env)");
    expect(text).toContain("backupSkip: realm");
    expect(text).toContain("IP_SESSION_SECRET: set");
    expect(text).toContain("IP_LLM_API_KEY: missing");
    expect(text).not.toContain("client-secret-value");
    expect(text).not.toContain("ip-db-pass");
    expect(text).not.toContain("s3cr3t");
  });
});

describe("realm usage", () => {
  it("exits 2 on an unknown command", () => {
    const h = harness(base);
    expect(runRealm(["nope"], h.io)).toBe(2);
  });
});
