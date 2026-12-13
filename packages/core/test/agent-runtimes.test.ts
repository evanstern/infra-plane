import { describe, expect, it } from "vitest";
import {
  createAgentRuntimeService,
  DEFAULT_AGENT_TOOL_SET,
  GateError,
  PortError,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubAgentRuntime } from "./support/stub-agent-runtime.js";

const setup = (env: Record<string, string> = {}) => {
  const store = createMiniStore();
  const created: { name: string; createdBy: string; toolSet: string | null | undefined }[] = [];
  const revoked: string[] = [];
  let n = 0;
  const built: unknown[] = [];
  const svc = createAgentRuntimeService({
    store,
    agentKeys: {
      create: async (name, createdBy, toolSet) => {
        created.push({ name, createdBy, toolSet });
        n += 1;
        return {
          key: {
            id: `key-${n}`,
            name,
            prefix: `pfx${n}`,
            createdBy,
            createdAt: new Date(),
            revokedAt: null,
            lastUsedAt: null,
            toolSet: toolSet ?? null,
            tier: "read-only",
          },
          secret: `ipk_secret_${n}`,
        };
      },
      revoke: async (id) => {
        revoked.push(id);
        return null;
      },
    },
    factories: {
      fake: (input) => {
        built.push(input);
        return createStubAgentRuntime();
      },
      hermes: (input) => {
        built.push(input);
        return createStubAgentRuntime();
      },
    },
    env: (name) => env[name],
  });
  return { svc, store, created, revoked, built };
};

const refused = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GateError);
  expect((err as GateError).code).toBe(code);
};

describe("agent runtimes", () => {
  it("adds a runtime, issuing an agent key once with the agent tool set", async () => {
    const { svc, created, store } = setup();
    const { runtime, secret } = await svc.add("op-1", { name: "demo", kind: "fake" });
    expect(secret).toBe("ipk_secret_1");
    expect(created).toEqual([
      { name: "runtime: demo", createdBy: "op-1", toolSet: DEFAULT_AGENT_TOOL_SET.id },
    ]);
    expect(runtime).toMatchObject({
      name: "demo",
      kind: "fake",
      keyId: "key-1",
      keyPrefix: "pfx1",
    });
    // The secret is nowhere in the stored record.
    const stored = await store.get("agent-runtime", runtime.id);
    expect(JSON.stringify(stored)).not.toContain("ipk_secret");
  });

  it("records the name of the API key variable, never a value", async () => {
    const { svc, store } = setup({ HERMES_KEY: "super-secret-value" });
    const { runtime } = await svc.add("op", {
      name: "h",
      kind: "hermes",
      baseUrl: "https://hermes.example.internal/",
      apiKeyEnv: "HERMES_KEY",
    });
    expect(runtime.apiKeyEnv).toBe("HERMES_KEY");
    expect(runtime.baseUrl).toBe("https://hermes.example.internal");
    expect(JSON.stringify(await store.get("agent-runtime", runtime.id))).not.toContain(
      "super-secret-value",
    );
  });

  it("refuses bad input, unknown kinds and duplicate names", async () => {
    const { svc } = setup();
    await refused(svc.add("op", { name: " ", kind: "fake" }), "bad-input");
    await refused(svc.add("op", { name: "a", kind: "openclaw" }), "unsupported");
    await refused(svc.add("op", { name: "a", kind: "hermes" }), "bad-input");
    await refused(
      svc.add("op", {
        name: "a",
        kind: "hermes",
        baseUrl: "https://h.example.internal",
        apiKeyEnv: "not a name",
      }),
      "bad-input",
    );
    await svc.add("op", { name: "a", kind: "fake" });
    await refused(svc.add("op", { name: "a", kind: "fake" }), "precheck-failed");
  });

  it("ensure returns the existing runtime and issues no second key", async () => {
    const { svc, created } = setup();
    const a = await svc.ensure("system", { name: "demo", kind: "fake" });
    const b = await svc.ensure("system", { name: "demo", kind: "fake" });
    expect(b.id).toBe(a.id);
    expect(created).toHaveLength(1);
  });

  it("revokes the key and marks the record, idempotently", async () => {
    const { svc, revoked } = setup();
    const { runtime } = await svc.add("op", { name: "demo", kind: "fake" });
    const r = await svc.revoke(runtime.id);
    expect(r?.revokedAt).not.toBeNull();
    expect((await svc.revoke(runtime.id))?.revokedAt).toBe(r?.revokedAt);
    expect(revoked).toEqual(["key-1", "key-1"]);
    expect(await svc.revoke("missing")).toBeNull();
    // A revoked name can be used again.
    await svc.add("op", { name: "demo", kind: "fake" });
  });

  it("builds an adapter once, reading its API key by name", async () => {
    const { svc, built } = setup({ HERMES_KEY: "k1" });
    const { runtime } = await svc.add("op", {
      name: "h",
      kind: "hermes",
      baseUrl: "https://h.example.internal",
      apiKeyEnv: "HERMES_KEY",
    });
    const p1 = await svc.port(runtime.id);
    expect(await svc.port(runtime.id)).toBe(p1);
    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({ apiKey: "k1" });
  });

  it("refuses an adapter whose API key variable is unset, naming only the variable", async () => {
    const { svc } = setup();
    const { runtime } = await svc.add("op", {
      name: "h",
      kind: "hermes",
      baseUrl: "https://h.example.internal",
      apiKeyEnv: "HERMES_KEY",
    });
    const err = await svc.port(runtime.id).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GateError);
    expect((err as GateError).message).toBe("HERMES_KEY is not set");
    await refused(svc.port("missing"), "not-found");
  });
});

describe("agent runtime check and capabilities (spec 079 D4)", () => {
  const withProbe = (probe: () => Promise<unknown>) => {
    const store = createMiniStore();
    const env: Record<string, string> = { K: "key-value" };
    const svc = createAgentRuntimeService({
      store,
      agentKeys: {
        create: async (name, createdBy) => ({
          key: {
            id: "key-1",
            name,
            prefix: "pfx",
            createdBy,
            createdAt: new Date(),
            revokedAt: null,
            lastUsedAt: null,
            toolSet: null,
            tier: "read-only",
          },
          secret: "ipk_secret",
        }),
        revoke: async () => null,
      },
      factories: {
        fake: () => createStubAgentRuntime(),
        hermes: () => Object.assign(createStubAgentRuntime(), { probe }),
      },
      env: (n) => env[n],
    });
    return svc;
  };
  const hermes = { name: "h", kind: "hermes", baseUrl: "https://h.example.internal" };

  it("reports reachable for an adapter without a probe, and the probe's outcome otherwise", async () => {
    const plain = withProbe(async () => ({}));
    const { runtime: fake } = await plain.add("op", { name: "f", kind: "fake" });
    expect(await plain.check(fake.id)).toMatchObject({ ok: true, status: "Reachable" });
    expect((await plain.capabilities(fake.id))?.cancel).toBeTypeOf("boolean");

    const { runtime } = await plain.add("op", { ...hermes, apiKeyEnv: "K" });
    expect(await plain.check(runtime.id)).toMatchObject({ ok: true, status: "Reachable" });

    const down = withProbe(async () => {
      throw new PortError("Unreachable", "the agent runtime could not be reached");
    });
    const { runtime: r2 } = await down.add("op", { ...hermes, apiKeyEnv: "K" });
    const out = await down.check(r2.id);
    expect(out).toEqual({
      ok: false,
      status: "Unreachable",
      detail: "the agent runtime could not be reached",
    });
    expect(JSON.stringify(out)).not.toContain("key-value");
  });

  it("names the variable when the key is not set, and is null for an unknown runtime", async () => {
    const svc = withProbe(async () => ({}));
    const { runtime } = await svc.add("op", { ...hermes, apiKeyEnv: "MISSING_KEY" });
    expect(await svc.check(runtime.id)).toEqual({
      ok: false,
      status: "NotConfigured",
      detail: "MISSING_KEY is not set",
    });
    expect(await svc.capabilities(runtime.id)).toBeNull();
    expect(await svc.check("nope")).toBeNull();
    await svc.revoke(runtime.id);
    expect(await svc.check(runtime.id)).toMatchObject({ ok: false, status: "Revoked" });
  });
});
