// Spec 115 D2, D3: the broker's configuration. Defaults keep today's behaviour (static for both
// kinds); `mint` and `app` name what they need; a vault item needs the serve URL; fake is demo only.
// Problems name the variable and the rule, never a value.

import { createAuditService } from "@infra-plane/core";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildCredentials } from "../src/credentials-wiring.js";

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
  IP_PVE_TOKEN_SECRET: "fixture-pve-token-secret",
};
const github: Env = {
  ...base,
  IP_GITHUB_TOKEN: "fixture-github-token",
  IP_CHANGE_REPOS: "example/infra",
};

const problemsOf = (env: Env): string => {
  try {
    loadConfig(env, () => "[]");
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("the broker's configuration", () => {
  it("defaults to static for both kinds (SC1)", () => {
    const c = loadConfig(base);
    expect(c.broker).toEqual({
      proxmox: { mode: "static", role: undefined, root: { source: "env" } },
      github: {
        mode: "static",
        appId: undefined,
        keyFile: undefined,
        installationId: undefined,
        root: { source: "env" },
      },
      vaultwardenServeUrl: null,
    });
  });

  it("mint needs a Proxmox hypervisor and a role, and reads the existing token by default", () => {
    expect(
      problemsOf({ ...base, IP_BROKER_PROXMOX: "mint", IP_BROKER_PVE_ROLE: "IpApply" }),
    ).toContain("IP_BROKER_PROXMOX: mint needs IP_HYPERVISOR=proxmox");
    expect(problemsOf({ ...pve, IP_BROKER_PROXMOX: "mint" })).toContain(
      "IP_BROKER_PVE_ROLE: is required when IP_BROKER_PROXMOX=mint",
    );
    expect(
      problemsOf({ ...pve, IP_BROKER_PROXMOX: "mint", IP_BROKER_PVE_ROLE: "Ip Apply" }),
    ).toContain("IP_BROKER_PVE_ROLE: must be a Proxmox role name");
    const c = loadConfig({ ...pve, IP_BROKER_PROXMOX: "mint", IP_BROKER_PVE_ROLE: "IpApply" });
    expect(c.broker.proxmox).toEqual({ mode: "mint", role: "IpApply", root: { source: "env" } });
  });

  it("a vault item for the root needs the serve URL", () => {
    const mint = { ...pve, IP_BROKER_PROXMOX: "mint", IP_BROKER_PVE_ROLE: "IpApply" };
    expect(problemsOf({ ...mint, IP_BROKER_ROOT_PROXMOX: "pve-root/token" })).toContain(
      "IP_BROKER_ROOT_PROXMOX: needs IP_VAULTWARDEN_SERVE_URL",
    );
    const c = loadConfig({
      ...mint,
      IP_BROKER_ROOT_PROXMOX: "pve-root/token",
      IP_VAULTWARDEN_SERVE_URL: "http://127.0.0.1:8087/",
    });
    expect(c.broker.proxmox.root).toEqual({ source: "vaultwarden", item: "pve-root/token" });
    expect(c.broker.vaultwardenServeUrl).toBe("http://127.0.0.1:8087");
    expect(problemsOf({ ...base, IP_VAULTWARDEN_SERVE_URL: "not a url" })).toContain(
      "IP_VAULTWARDEN_SERVE_URL: must be an http(s) URL",
    );
  });

  it("app needs the App id, a key and the repositories it issues for", () => {
    const problems = problemsOf({ ...base, IP_BROKER_GITHUB: "app" });
    expect(problems).toContain("IP_BROKER_GITHUB_APP_ID: is required");
    expect(problems).toContain("IP_BROKER_GITHUB_APP_KEY_FILE: is required");
    expect(problems).toContain("IP_BROKER_GITHUB: app needs IP_CHANGE_REPOS or IP_AGENT_PR_REPOS");
    const c = loadConfig({
      ...github,
      IP_BROKER_GITHUB: "app",
      IP_BROKER_GITHUB_APP_ID: "424242",
      IP_BROKER_GITHUB_APP_KEY_FILE: "/run/secrets/app-key",
      IP_BROKER_GITHUB_INSTALLATION_ID: "9001",
    });
    expect(c.broker.github).toEqual({
      mode: "app",
      appId: "424242",
      keyFile: "/run/secrets/app-key",
      installationId: "9001",
      root: { source: "env" },
    });
  });

  it("refuses settings that only a mode uses, naming the variable", () => {
    expect(problemsOf({ ...base, IP_BROKER_PVE_ROLE: "IpApply" })).toContain(
      "IP_BROKER_PVE_ROLE: is only used with IP_BROKER_PROXMOX=mint",
    );
    expect(problemsOf({ ...base, IP_BROKER_GITHUB_APP_ID: "1" })).toContain(
      "IP_BROKER_GITHUB_APP_ID: is only used with IP_BROKER_GITHUB=app",
    );
    expect(problemsOf({ ...base, IP_BROKER_PROXMOX: "turbo" })).toContain("IP_BROKER_PROXMOX");
  });

  it("fake is for the demo and is refused in production", () => {
    expect(loadConfig({ ...base, IP_BROKER_PROXMOX: "fake" }).broker.proxmox.mode).toBe("fake");
    const prod = problemsOf({ ...base, NODE_ENV: "production", IP_BROKER_GITHUB: "fake" });
    expect(prod).toContain("IP_BROKER_GITHUB: fake is not allowed when NODE_ENV=production");
  });

  it("never echoes a secret in a problem", () => {
    const all = problemsOf({
      ...pve,
      IP_BROKER_PROXMOX: "mint",
      IP_BROKER_PVE_ROLE: "bad role",
      IP_BROKER_ROOT_PROXMOX: "pve-root/token",
    });
    expect(all).not.toContain("fixture-pve-token-secret");
  });
});

describe("the broker wiring", () => {
  const wiring = (env: Env) => {
    const store = createMemoryStore();
    const clock = () => new Date();
    return buildCredentials(loadConfig(env), {
      store,
      audit: createAuditService(store, clock),
      clock,
    });
  };

  it("builds static brokers that mint nothing and no job by default", () => {
    const built = wiring(base);
    expect(built.service.mints("proxmox")).toBe(false);
    expect(built.service.mints("github")).toBe(false);
    expect(built.job).toBeNull();
  });

  it("builds the minting adapters the config names, with the job", async () => {
    const built = wiring({
      ...github,
      ...pve,
      IP_BROKER_PROXMOX: "mint",
      IP_BROKER_PVE_ROLE: "IpApply",
      IP_BROKER_ROOT_PROXMOX: "pve-root/token",
      IP_VAULTWARDEN_SERVE_URL: "http://127.0.0.1:8087",
      IP_BROKER_GITHUB: "app",
      IP_BROKER_GITHUB_APP_ID: "424242",
      IP_BROKER_GITHUB_APP_KEY_FILE: "/run/secrets/app-key",
    });
    expect(built.service.mints("proxmox")).toBe(true);
    expect(built.service.mints("github")).toBe(true);
    expect(built.job?.id).toBe("credentials.revoke-retry");
    const view = await built.service.view();
    expect(view.adapters).toEqual([
      {
        kind: "proxmox",
        adapter: "proxmox",
        mints: true,
        rootSource: "vaultwarden",
        rootName: "pve-root/token",
      },
      {
        kind: "github",
        adapter: "github-app",
        mints: true,
        rootSource: "env",
        rootName: "IP_BROKER_GITHUB_APP_KEY_FILE",
      },
    ]);
    // Names only: no token, key or secret is in the view.
    expect(JSON.stringify(view)).not.toContain("fixture-pve-token-secret");
  });
});
