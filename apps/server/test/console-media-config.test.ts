// T011 (spec 062): console credential, media servers file, disk ceiling, and their wiring. No host
// is contacted; the media file is read through the injected reader.
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { buildMedia } from "../src/media-wiring.js";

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
  IP_PVE_TOKEN_ID: "svc@pve!ip",
  IP_PVE_TOKEN_SECRET: "token-secret-value",
};
const FILE = "/etc/infra-plane/media.json";
const withFile = (servers: unknown, env: Env = {}) =>
  loadConfig({ ...base, IP_MEDIA_FILE: FILE, ...env }, () => JSON.stringify(servers));
const problemsOf = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    if (e instanceof ConfigError) return e.problems.join("\n");
    throw e;
  }
  throw new Error("expected ConfigError");
};

describe("console credential", () => {
  it("is absent unless both variables are set", () => {
    expect(loadConfig(pve).hypervisor).toMatchObject({ kind: "proxmox" });
    expect((loadConfig(pve).hypervisor as { console?: unknown }).console).toBeUndefined();
  });

  it("is carried to the Proxmox settings when set", () => {
    const c = loadConfig({
      ...pve,
      IP_PVE_CONSOLE_USER: "console@pve",
      IP_PVE_CONSOLE_PASSWORD: "console-pass-value",
    });
    expect(c.hypervisor).toMatchObject({
      kind: "proxmox",
      console: { user: "console@pve", password: "console-pass-value" },
    });
  });

  it("reads the password from IP_PVE_CONSOLE_PASSWORD_FILE", () => {
    const c = loadConfig(
      { ...pve, IP_PVE_CONSOLE_USER: "console@pve", IP_PVE_CONSOLE_PASSWORD_FILE: "/run/secret" },
      () => "from-file\n",
    );
    expect(c.hypervisor).toMatchObject({ console: { password: "from-file" } });
  });

  it("refuses one without the other, naming variables only", () => {
    const p = problemsOf(() => loadConfig({ ...pve, IP_PVE_CONSOLE_USER: "console@pve" }));
    expect(p).toContain("IP_PVE_CONSOLE_PASSWORD");
    const q = problemsOf(() =>
      loadConfig({ ...pve, IP_PVE_CONSOLE_PASSWORD: "console-pass-value" }),
    );
    expect(q).toContain("IP_PVE_CONSOLE_USER");
    expect(q).not.toContain("console-pass-value");
  });
});

describe("disk ceiling", () => {
  it("is null by default and a whole number of GiB when set", () => {
    expect(loadConfig(base).diskCeilingGiB).toBeNull();
    expect(loadConfig({ ...base, IP_DISK_CEILING_GIB: "2048" }).diskCeilingGiB).toBe(2048);
  });
  it("refuses a value that is not a positive whole number", () => {
    for (const v of ["0", "-5", "1.5", "lots"]) {
      expect(problemsOf(() => loadConfig({ ...base, IP_DISK_CEILING_GIB: v }))).toContain(
        "IP_DISK_CEILING_GIB",
      );
    }
  });
});

describe("media servers", () => {
  it("is absent when nothing is set", () => {
    expect(loadConfig(base).media).toBeNull();
  });

  it("IP_MEDIA=fake gives the demo source", () => {
    expect(loadConfig({ ...base, IP_MEDIA: "fake" }).media).toEqual({ source: "fake" });
    expect(
      problemsOf(() => loadConfig({ ...base, IP_MEDIA: "fake", NODE_ENV: "production" })),
    ).toContain("IP_MEDIA: fake is not allowed when NODE_ENV=production");
  });

  it("parses a file of servers placed on a VM and on a stack", () => {
    const c = withFile(
      [
        {
          name: "emby-main",
          kind: "emby",
          url: "http://emby.example.internal:8096",
          tokenEnv: "IP_TEST_EMBY_KEY",
          entity: "vm:101",
        },
        { name: "demo", kind: "fake", entity: "stack:docker-a/media" },
      ],
      { IP_TEST_EMBY_KEY: "emby-key-value" },
    );
    expect(c.media).toMatchObject({ source: "file", file: FILE });
    expect(c.media?.source === "file" && c.media.servers.map((s) => s.entity)).toEqual([
      "vm:101",
      "stack:docker-a/media",
    ]);
  });

  it("refuses bad entries and never prints a token", () => {
    const p = problemsOf(() =>
      withFile(
        [
          { name: "a", kind: "emby", url: "nope", tokenEnv: "IP_TEST_UNSET", entity: "vm:2" },
          { name: "a", kind: "emby", entity: "vm:1" },
        ],
        {},
      ),
    );
    expect(p).toContain("IP_MEDIA_FILE");
    expect(p).toContain("url must be an http(s) URL");
    expect(p).toContain("IP_TEST_UNSET is not set");
    expect(p).toContain("duplicate server name");
    expect(p).toContain("tokenEnv is required for kind emby");
  });

  it("refuses an entity that is not a VM or a stack", () => {
    const p = problemsOf(() => withFile([{ name: "a", kind: "fake", entity: "node:pve" }], {}));
    expect(p).toContain("entity must be vm:<vmid> or stack:<host>/<stack>");
  });

  it("refuses IP_MEDIA with IP_MEDIA_FILE and a file that is not JSON", () => {
    expect(
      problemsOf(() => loadConfig({ ...base, IP_MEDIA: "fake", IP_MEDIA_FILE: FILE }, () => "[]")),
    ).toContain("choose one");
    expect(problemsOf(() => loadConfig({ ...base, IP_MEDIA_FILE: FILE }, () => "{nope"))).toContain(
      "is not valid JSON",
    );
  });
});

describe("buildMedia", () => {
  it("builds nothing without configuration", () => {
    expect(buildMedia(loadConfig(base), {})).toBeNull();
  });

  it("builds the demo's fake server placed on the GPU VM", () => {
    const placements = buildMedia(loadConfig({ ...base, IP_MEDIA: "fake" }), {});
    expect(placements?.map((p) => [p.port.kind, p.entity])).toEqual([["fake", "vm:9003"]]);
  });

  it("builds an Emby adapter with the key read from the named variable", () => {
    const c = withFile(
      [
        {
          name: "emby-main",
          kind: "emby",
          url: "http://emby.example.internal:8096",
          tokenEnv: "IP_TEST_EMBY_KEY",
          entity: "vm:101",
        },
      ],
      { IP_TEST_EMBY_KEY: "emby-key-value" },
    );
    const placements = buildMedia(c, { env: { IP_TEST_EMBY_KEY: "emby-key-value" } });
    expect(placements?.[0]?.port).toMatchObject({ name: "emby-main", kind: "emby" });
    expect(JSON.stringify(placements?.[0]?.port)).not.toContain("emby-key-value");
  });
});
