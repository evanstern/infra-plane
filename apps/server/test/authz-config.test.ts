import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAuditService } from "@infra-plane/core";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { AuthzPolicyError, buildAuthorization } from "../src/authz-wiring.js";
import { ConfigError, type Env, loadConfig } from "../src/config.js";

const base: Env = {
  IP_PUBLIC_URL: "http://localhost:8080/",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: ["s3cr3t", "value", "that", "is", "long", "enough", "123456"].join("-"),
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};

const files: Record<string, string> = {
  "/etc/ip/bindings.json": JSON.stringify([
    { principal: { kind: "user", id: "sub-viewer" }, role: "viewer", scope: "all" },
  ]),
  "/etc/ip/policies.cedar": 'forbid (principal, action == Action::"read", resource);',
  "/etc/ip/broken.cedar": "this is not cedar",
};
const read = (p: string): string => {
  const text = files[p];
  if (text === undefined) throw new Error("ENOENT");
  return text;
};

describe("authorization config", () => {
  it("defaults to legacy with nothing to seed", () => {
    const c = loadConfig(base, read);
    expect(c.authz).toEqual({ engine: "legacy", policies: [], bindings: [] });
  });

  it("reads the policy and bindings files under cedar", () => {
    const c = loadConfig(
      {
        ...base,
        IP_AUTHZ: "cedar",
        IP_AUTHZ_POLICY_FILE: "/etc/ip/policies.cedar",
        IP_AUTHZ_BINDINGS_FILE: "/etc/ip/bindings.json",
      },
      read,
    );
    expect(c.authz.engine).toBe("cedar");
    expect(c.authz.policies[0]?.name).toBe("policies.cedar");
    expect(c.authz.bindings).toHaveLength(1);
  });

  it("refuses the files without cedar, an unknown engine, and unreadable or invalid files", () => {
    const fail = (env: Env): ConfigError => {
      try {
        loadConfig(env, read);
      } catch (err) {
        if (err instanceof ConfigError) return err;
        throw err;
      }
      throw new Error("expected ConfigError");
    };
    expect(fail({ ...base, IP_AUTHZ_POLICY_FILE: "/etc/ip/policies.cedar" }).message).toContain(
      "IP_AUTHZ_POLICY_FILE",
    );
    expect(fail({ ...base, IP_AUTHZ_BINDINGS_FILE: "/etc/ip/bindings.json" }).message).toContain(
      "IP_AUTHZ_BINDINGS_FILE",
    );
    expect(fail({ ...base, IP_AUTHZ: "nope" }).message).toContain("IP_AUTHZ");
    expect(
      fail({ ...base, IP_AUTHZ: "cedar", IP_AUTHZ_BINDINGS_FILE: "/missing" }).message,
    ).toContain("cannot be read");
    expect(
      fail({ ...base, IP_AUTHZ: "cedar", IP_AUTHZ_POLICY_FILE: "/missing" }).message,
    ).toContain("IP_AUTHZ_POLICY_FILE");
  });
});

describe("authorization start-up", () => {
  const build = (env: Env) => {
    const config = loadConfig(env, read);
    const store = createMemoryStore();
    const clock = () => new Date("2026-01-01T00:00:00Z");
    const audit = createAuditService(store, clock);
    return { built: buildAuthorization(config, { store, audit, clock }) };
  };

  it("is a no-op under legacy", async () => {
    const { built } = build(base);
    expect(await built.start()).toEqual({ seededOwners: 0, seededBindings: 0 });
  });

  it("refuses an invalid policy set, naming the policy", async () => {
    const { built } = build({
      ...base,
      IP_AUTHZ: "cedar",
      IP_AUTHZ_POLICY_FILE: "/etc/ip/broken.cedar",
    });
    await expect(built.start()).rejects.toBeInstanceOf(AuthzPolicyError);
  });

  it("seeds owners and bindings once; a second start adds nothing", async () => {
    const { built } = build({
      ...base,
      IP_AUTHZ: "cedar",
      IP_AUTHZ_BINDINGS_FILE: "/etc/ip/bindings.json",
    });
    const first = await built.start();
    expect(first.seededBindings).toBe(1);
    const second = await built.start();
    expect(second.seededBindings).toBe(0);
    expect(second.seededOwners).toBe(0);
  });
});

describe("the demo", () => {
  const demo = join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../deploy/demo/authz-bindings.json",
  );
  it("seeds a viewer on all, an operator on one stack and a household member", () => {
    const c = loadConfig({ ...base, IP_AUTHZ: "cedar", IP_AUTHZ_BINDINGS_FILE: demo }, (p) =>
      readFileSync(p, "utf8"),
    );
    expect(c.authz.bindings.map((b) => [b.principal.id, b.role])).toEqual([
      ["fake-viewer", "viewer"],
      ["fake-media", "operator"],
      ["fake-household", "household"],
    ]);
    expect(c.authz.bindings[1]?.scope).toEqual(["stack:docker-example-01/shop"]);
  });

  it("is not on by default: prod config stays legacy", () => {
    expect(loadConfig(base, read).authz.engine).toBe("legacy");
  });
});
