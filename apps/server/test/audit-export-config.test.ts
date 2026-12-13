// Spec 123 T004: IP_AUDIT_EXPORT_FILE is parsed and schema-checked at start-up, and a bad file
// fails with an error that names the docs page. A header holds a secret reference, never a value.
import { REALM_SECTIONS } from "@infra-plane/contracts";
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
const FILE = "/etc/infra-plane/audit-export.yaml";

const loadText = (text: string, extra: Env = {}) =>
  loadConfig({ ...base, IP_AUDIT_EXPORT_FILE: FILE, ...extra }, (p) => (p === FILE ? text : ""));
const problemsOf = (text: string): string => {
  try {
    loadText(text);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_AUDIT_EXPORT_FILE", () => {
  it("is off when unset, with content export off", () => {
    expect(loadConfig(base).auditExport).toEqual({ file: null, content: "off" });
  });

  it("reads a YAML file and fills the defaults", () => {
    const c = loadText(
      [
        "endpoint: https://collector.example.internal:4318",
        "headers:",
        "  - name: Authorization",
        "    env: AUDIT_EXPORT_TOKEN",
        "    prefix: 'Bearer '",
      ].join("\n"),
    );
    expect(c.auditExport.file).toEqual({
      adapter: "otlp-http",
      endpoint: "https://collector.example.internal:4318",
      headers: [{ name: "Authorization", env: "AUDIT_EXPORT_TOKEN", prefix: "Bearer " }],
      serviceName: "infra-plane",
      intervalSec: 60,
      settleSec: 120,
      batchRows: 500,
      backfill: false,
      enabled: true,
    });
  });

  it("reads IP_AUDIT_EXPORT_CONTENT, and refuses a value it does not know", () => {
    const file = "endpoint: https://collector.example.internal:4318";
    expect(loadText(file, { IP_AUDIT_EXPORT_CONTENT: "args" }).auditExport.content).toBe("args");
    expect(() => loadText(file, { IP_AUDIT_EXPORT_CONTENT: "prompts" })).toThrow(
      /IP_AUDIT_EXPORT_CONTENT/,
    );
  });

  it("names the file, the key and the docs page when the file is wrong", () => {
    const p = problemsOf("endpoint: not-a-url");
    expect(p).toContain("IP_AUDIT_EXPORT_FILE");
    expect(p).toContain(FILE);
    expect(p).toContain("endpoint");
    expect(p).toContain("docs/audit-export.md");
  });

  it("requires an endpoint for otlp-http, and refuses an unknown key", () => {
    expect(problemsOf("adapter: otlp-http")).toContain("endpoint");
    expect(problemsOf("endpoint: https://c.example.internal\nunknownKey: 1")).toContain(
      "unknownKey",
    );
  });

  it("refuses a header that carries a value, or both references, or none", () => {
    const head = "endpoint: https://c.example.internal\nheaders:\n";
    expect(problemsOf(`${head}  - name: Authorization\n    value: Bearer abc`)).toContain("value");
    expect(
      problemsOf(`${head}  - name: Authorization\n    env: A_B\n    file: /run/secrets/x`),
    ).toContain("exactly one");
    expect(problemsOf(`${head}  - name: Authorization`)).toContain("exactly one");
  });

  it("refuses an endpoint with credentials in it, and a file that is not an object", () => {
    expect(problemsOf("endpoint: https://user:pass@c.example.internal")).toContain("credentials");
    expect(problemsOf("- a\n- b")).toContain("one object");
  });

  it("is a realm section, so the manifest can carry it", () => {
    expect(REALM_SECTIONS.find((r) => r.variable === "IP_AUDIT_EXPORT_FILE")).toMatchObject({
      section: "auditExport",
      doc: "docs/audit-export.md",
    });
  });
});
