// Spec 111 R3: IP_CERT_RENEWAL (file | fake) and IP_CERT_RENEWAL_FILE. The file is schema-checked at
// start-up and its errors name docs/cert-renewal.md; fake needs the demo expiry source and is
// refused in production; file needs the expiry watch and runbook commands.
import { createDemoExpiry } from "@infra-plane/expiry-fake";
import { describe, expect, it } from "vitest";
import { buildCertRenewal } from "../src/cert-renewal-wiring.js";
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

const entry = {
  id: "www",
  item: "tls-a:certificate:www.example.internal:443",
  host: "vm:9001",
  account: "runbook",
  renew: ["certbot", "renew"],
  reload: ["systemctl", "reload", "nginx"],
};

const EXPIRY_FILE = JSON.stringify({
  sources: [
    { name: "tls-a", adapter: "tls", targets: [{ host: "www.example.internal", port: 443 }] },
  ],
});

const reader =
  (renewal: unknown) =>
  (path: string): string =>
    path === "/etc/ip/cert-renewal.json"
      ? typeof renewal === "string"
        ? renewal
        : JSON.stringify(renewal)
      : EXPIRY_FILE;

const fileEnv: Env = {
  ...base,
  IP_EXPIRY_FILE: "/etc/ip/expiry.json",
  IP_RUNBOOK_COMMANDS: "fake",
  IP_CERT_RENEWAL: "file",
  IP_CERT_RENEWAL_FILE: "/etc/ip/cert-renewal.json",
};

const problemsOf = (env: Env, read: (p: string) => string): string => {
  try {
    loadConfig(env, read);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_CERT_RENEWAL", () => {
  it("is off when unset", () => {
    const c = loadConfig(base);
    expect(c.certRenewal).toBeNull();
    expect(
      buildCertRenewal(c, { clock: () => new Date(), hostCommand: null, expiryFakes: [] }),
    ).toBeNull();
  });

  it("file reads the entries and builds the command adapter over the host-command port", () => {
    const c = loadConfig(fileEnv, reader({ entries: [entry] }));
    expect(c.certRenewal).toMatchObject({ source: "file", file: "/etc/ip/cert-renewal.json" });
    const port = buildCertRenewal(c, {
      clock: () => new Date(),
      hostCommand: {
        kind: "stub",
        targets: () => [],
        run: async () => Promise.reject(new Error("no")),
      },
      expiryFakes: [],
    });
    expect(port?.kind).toBe("command");
    expect(port?.targets().map((t) => [t.id, t.item, t.timeoutSec])).toEqual([
      ["www", entry.item, 120],
    ]);
  });

  it("the file alone implies file mode", () => {
    const { IP_CERT_RENEWAL: _omit, ...env } = fileEnv;
    expect(loadConfig(env, reader({ entries: [entry] })).certRenewal?.source).toBe("file");
  });

  it("names docs/cert-renewal.md and the rule for a bad file, never an argument", () => {
    const bad = {
      entries: [
        { ...entry, renew: [] },
        { ...entry, account: "root", id: "b", item: "z" },
      ],
    };
    const text = problemsOf(fileEnv, reader(bad));
    expect(text).toContain("IP_CERT_RENEWAL_FILE: /etc/ip/cert-renewal.json");
    expect(text).toContain("entries.0.renew");
    expect(text).toContain("entries.1.account");
    expect(text).toContain("docs/cert-renewal.md");
    expect(problemsOf(fileEnv, reader("{not json"))).toMatch(/is not valid JSON/);
    expect(problemsOf(fileEnv, reader({ entries: [entry, entry] }))).toMatch(/duplicate id www/);
    expect(problemsOf(fileEnv, reader({ entries: [entry, { ...entry, id: "b" }] }))).toMatch(
      /two entries renew the item/,
    );
  });

  it("file needs the file, the expiry watch and runbook commands", () => {
    expect(problemsOf({ ...base, IP_CERT_RENEWAL: "file" }, reader({ entries: [] }))).toMatch(
      /file needs IP_CERT_RENEWAL_FILE/,
    );
    const { IP_EXPIRY_FILE: _e, ...noExpiry } = fileEnv;
    expect(problemsOf(noExpiry, reader({ entries: [entry] }))).toMatch(/needs the expiry watch/);
    const { IP_RUNBOOK_COMMANDS: _r, ...noCommands } = fileEnv;
    expect(problemsOf(noCommands, reader({ entries: [entry] }))).toMatch(
      /needs IP_RUNBOOK_COMMANDS=ssh/,
    );
  });

  it("fake needs IP_EXPIRY=fake, is refused in production, and moves the demo date", async () => {
    const env = { ...base, IP_EXPIRY: "fake", IP_CERT_RENEWAL: "fake" };
    const c = loadConfig(env);
    const fake = createDemoExpiry();
    const port = buildCertRenewal(c, {
      clock: () => new Date(),
      hostCommand: null,
      expiryFakes: [fake],
    });
    expect(port?.kind).toBe("fake");
    expect(port?.targets().map((t) => t.item)).toEqual([
      "demo:certificate:wiki.example.internal:443",
    ]);
    expect(problemsOf({ ...base, IP_CERT_RENEWAL: "fake" }, () => "[]")).toMatch(
      /fake needs IP_EXPIRY=fake/,
    );
    expect(problemsOf({ ...env, NODE_ENV: "production" }, () => "[]")).toContain(
      "IP_CERT_RENEWAL: fake is not allowed when NODE_ENV=production",
    );
    expect(problemsOf({ ...base, IP_CERT_RENEWAL: "acme" }, () => "[]")).toContain(
      "IP_CERT_RENEWAL",
    );
  });
});
