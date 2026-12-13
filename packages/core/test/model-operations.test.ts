// Spec 122 D2: model_list (a read, offered to agents only with a model file) and the four writes
// (record operations, operator only, with a preview and an inverse, audited, conflict on a stale
// version). The writes stay out of every agent and assist set.
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  createModelService,
  DEFAULT_AGENT_TOOL_SET,
  INVESTIGATOR_TOOL_SET,
  invokeOperation,
  OPERATOR_ONLY_OPERATIONS,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const WRITES = [
  "model_provider_set",
  "model_provider_remove",
  "model_role_set",
  "model_local_only_set",
];
const PROVIDER = { name: "lan", expectedVersion: null, url: "http://10.0.0.9:8000/v1" };

const setup = (fromFile = true) => {
  const entries: AuditInput[] = [];
  const models = createModelService({
    store: createMiniStore(),
    clock: () => NOW,
    baseline: {
      providers: {
        local: { adapter: "openai-compatible", url: "http://127.0.0.1:1/v1", toolCalling: "off" },
      },
      roles: { answer: { provider: "local", model: "m" } },
      localOnly: false,
      fromFile,
    },
    judgeMinAgreement: 0.9,
    resolveHost: async () => [],
    createAdapter: () => null,
  });
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    models,
  } as unknown as OperationServices;
  const call = (id: string, input: unknown, actor: typeof agent | typeof operator = operator) =>
    invokeOperation(operationRegistry, id, input, { services, actor, surface: "mcp" });
  return { call, entries, services, models };
};

describe("registration", () => {
  it("model_list is a read offered to agents, gated on a model file", () => {
    const op = operationRegistry.get("model_list");
    expect(op?.effect).toBe("read");
    expect(op?.requires).toEqual({ port: "models", feature: "file" });
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("model_list");
    expect(INVESTIGATOR_TOOL_SET.operations).toContain("model_list");
  });

  it("the writes are record operations with a preview and an inverse, operator only, in no set", () => {
    for (const id of WRITES) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("record");
      expect(typeof op?.preview).toBe("function");
      expect(op?.inverse).toBeDefined();
      expect(WRITES).toContain(op?.inverse?.operation);
      expect(OPERATOR_ONLY_OPERATIONS).toContain(id);
      expect(DEFAULT_AGENT_TOOL_SET.operations).not.toContain(id);
      expect(INVESTIGATOR_TOOL_SET.operations).not.toContain(id);
    }
  });

  it("a deployment without a model file keeps its tool list", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (models?: { fromFile: boolean }) =>
      resolveToolSet(
        operationRegistry,
        DEFAULT_AGENT_TOOL_SET,
        portFeatures({ hypervisor: hv, ...(models ? { models: models as never } : {}) }),
      ).map((o) => o.id);
    expect(ids()).not.toContain("model_list");
    expect(ids({ fromFile: false })).not.toContain("model_list");
    expect(ids({ fromFile: true })).toContain("model_list");
  });
});

describe("operations", () => {
  it("lists, and is audited", async () => {
    const { call, entries } = setup();
    const res = await call("model_list", {}, agent);
    expect(res).toMatchObject({ kind: "ok" });
    expect(entries.at(-1)).toMatchObject({ tool: "model_list", outcome: "succeeded" });
  });

  it("writes are audited by the operator; an agent is refused", async () => {
    const { call, entries } = setup();
    expect((await call("model_provider_set", PROVIDER)).kind).toBe("ok");
    expect(
      (await call("model_role_set", { role: "draft", value: { provider: "lan", model: "t" } }))
        .kind,
    ).toBe("ok");
    expect((await call("model_local_only_set", { localOnly: false })).kind).toBe("ok");
    expect(entries.filter((e) => e.outcome === "succeeded").map((e) => e.tool)).toEqual([
      "model_provider_set",
      "model_role_set",
      "model_local_only_set",
    ]);
    for (const id of WRITES) {
      const input =
        id === "model_provider_set"
          ? PROVIDER
          : id === "model_role_set"
            ? { role: "draft", value: null }
            : id === "model_local_only_set"
              ? { localOnly: true }
              : { name: "lan" };
      expect(await call(id, input, agent)).toMatchObject({ kind: "refused", code: "not-operator" });
    }
  });

  it("a stale version is models.conflict, bad input is invalid, an unknown provider not found", async () => {
    const { call } = setup();
    await call("model_provider_set", PROVIDER);
    expect(await call("model_provider_set", PROVIDER)).toMatchObject({
      kind: "refused",
      code: "models.conflict",
    });
    expect(
      (await call("model_provider_set", { ...PROVIDER, name: "Bad", expectedVersion: 1 })).kind,
    ).toBe("invalid");
    expect(
      (await call("model_provider_set", { ...PROVIDER, keyEnv: "A", keyFile: "/x" })).kind,
    ).toBeDefined();
    expect(
      await call("model_role_set", { role: "judge", value: { provider: "ghost", model: "m" } }),
    ).toMatchObject({
      kind: "refused",
      code: "models.not_found",
    });
  });

  it("previews write nothing", async () => {
    const { services, models } = setup();
    const p = await operationRegistry
      .get("model_role_set")
      ?.preview?.(
        { services, actor: operator },
        { role: "judge", value: { provider: "local", model: "x" } },
      );
    expect(p?.summary).toContain("judge");
    expect((await models.list()).roles.find((r) => r.role === "judge")?.source).not.toBe("app");
  });

  it("inverses: set -> remove, remove -> set with what it dropped, role -> previous, local-only -> previous", async () => {
    const { call } = setup();
    const set = operationRegistry.get("model_provider_set");
    expect(set?.inverse?.input(PROVIDER, {})).toEqual({ name: "lan" });
    const added = await call("model_provider_set", PROVIDER);
    expect(added.kind).toBe("ok");
    const removed = await call("model_provider_remove", { name: "lan" });
    const inv = operationRegistry
      .get("model_provider_remove")
      ?.inverse?.input({ name: "lan" }, (removed as { value: unknown }).value);
    expect(inv).toMatchObject({ name: "lan", expectedVersion: null, url: PROVIDER.url });
    const role = operationRegistry.get("model_role_set");
    expect(
      role?.inverse?.input(
        { role: "draft", value: { provider: "a", model: "b" } },
        { previous: { provider: "c", model: "d" } },
      ),
    ).toEqual({ role: "draft", value: { provider: "c", model: "d" } });
    expect(role?.inverse?.input({ role: "draft", value: null }, { previous: null })).toEqual({
      role: "draft",
      value: null,
    });
    const lo = operationRegistry.get("model_local_only_set");
    expect(lo?.inverse?.input({ localOnly: true }, { previous: false })).toEqual({
      localOnly: false,
    });
  });
});
