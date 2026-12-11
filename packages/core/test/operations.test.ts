// T004: the operation registry and invokeOperation (spec 037): unique ids, audit order, refusal,
// failure, the created plan link, resultTarget and the PortError code mapping.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type AuditInput,
  createRegistry,
  defineOperation,
  invokeOperation,
  OperationRefusal,
  type OperationServices,
  PortError,
  portErrorToolCode,
} from "../src/index.js";

const makeServices = (failOn?: AuditInput["outcome"]) => {
  const entries: AuditInput[] = [];
  const services = {
    audit: {
      record: async (input: AuditInput) => {
        if (input.outcome === failOn) throw new Error("audit store down");
        entries.push(input);
        return input as never;
      },
      verify: async () => ({ intact: true as const }),
    },
  } as unknown as OperationServices;
  return { services, entries };
};

const agent = { kind: "agent", keyId: "k1" } as const;
const opts = (services: OperationServices) => ({
  services,
  actor: agent,
  surface: "mcp" as const,
});

const echo = defineOperation({
  id: "echo",
  description: "echo",
  input: z.object({ vmid: z.number() }),
  effect: "read",
  audit: { target: (a) => ({ vmid: a.vmid }) },
  run: async (_ctx, a) => ({ vmid: a.vmid }),
});

describe("createRegistry", () => {
  it("keeps order and looks up by id", () => {
    const other = defineOperation({
      id: "other",
      description: "o",
      input: z.object({}),
      effect: "read",
      run: async () => ({}),
    });
    const r = createRegistry([echo, other]);
    expect(r.list.map((o) => o.id)).toEqual(["echo", "other"]);
    expect(r.get("other")).toBe(other);
    expect(r.get("missing")).toBeUndefined();
  });

  it("rejects a duplicate id", () => {
    expect(() => createRegistry([echo, echo])).toThrow(/duplicate operation id: echo/);
  });
});

describe("invokeOperation", () => {
  it("audits allowed then succeeded with tool, args and target, and returns the value", async () => {
    const { services, entries } = makeServices();
    const res = await invokeOperation(createRegistry([echo]), "echo", { vmid: 7 }, opts(services));
    expect(res).toEqual({ kind: "ok", value: { vmid: 7 } });
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    for (const e of entries) {
      expect(e).toMatchObject({
        surface: "mcp",
        tool: "echo",
        args: { vmid: 7 },
        target: { vmid: 7 },
        planId: null,
        actor: agent,
      });
    }
  });

  it("passes the context, caller included, to run", async () => {
    const { services } = makeServices();
    const op = defineOperation({
      id: "ctx",
      description: "c",
      input: z.object({}),
      effect: "read",
      run: async (ctx) => ({ actor: ctx.actor, caller: ctx.caller ?? null }),
    });
    const caller = { keyId: "k1", keyName: "name" };
    const res = await invokeOperation(
      createRegistry([op]),
      "ctx",
      {},
      { ...opts(services), caller },
    );
    expect(res).toEqual({ kind: "ok", value: { actor: agent, caller } });
  });

  it("records a refusal as refused with the reason and returns code and detail", async () => {
    const { services, entries } = makeServices();
    const op = defineOperation({
      id: "refuse",
      description: "r",
      input: z.object({}),
      effect: "read",
      run: async (): Promise<Record<string, unknown>> => {
        throw new OperationRefusal("not-found: nope", "not-found", "nope");
      },
    });
    const res = await invokeOperation(createRegistry([op]), "refuse", {}, opts(services));
    expect(res).toEqual({
      kind: "refused",
      code: "not-found",
      message: "not-found: nope",
      detail: "nope",
    });
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "refused"]);
    expect(entries[1]?.reason).toBe("not-found: nope");
  });

  it("records any other throw as failed: PortError by mapping, the rest as internal", async () => {
    const { services, entries } = makeServices();
    let err: unknown = new PortError("Unreachable", "down");
    const op = defineOperation({
      id: "boom",
      description: "b",
      input: z.object({}),
      effect: "read",
      run: async (): Promise<Record<string, unknown>> => {
        throw err;
      },
    });
    const reg = createRegistry([op]);
    expect(await invokeOperation(reg, "boom", {}, opts(services))).toEqual({
      kind: "failed",
      code: "unreachable",
      reason: "down",
    });
    err = new Error("kaboom");
    expect(await invokeOperation(reg, "boom", {}, opts(services))).toEqual({
      kind: "failed",
      code: "internal",
      reason: "kaboom",
    });
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "failed", "allowed", "failed"]);
    expect(entries[3]?.reason).toBe("kaboom");
  });

  it("links the outcome entry to a plan the result created, not the intent entry", async () => {
    const { services, entries } = makeServices();
    const op = defineOperation({
      id: "plan",
      description: "p",
      input: z.object({}),
      effect: "change",
      run: async () => ({ id: "urn:infra-plane:plan:abc" }),
    });
    await invokeOperation(createRegistry([op]), "plan", {}, opts(services));
    expect(entries.map((e) => e.planId)).toEqual([null, "urn:infra-plane:plan:abc"]);
  });

  it("keeps the input's own planId over a result id", async () => {
    const { services, entries } = makeServices();
    const op = defineOperation({
      id: "plan2",
      description: "p",
      input: z.object({ planId: z.string() }),
      effect: "read",
      audit: { planId: (a) => a.planId },
      run: async () => ({ id: "urn:infra-plane:plan:other" }),
    });
    await invokeOperation(createRegistry([op]), "plan2", { planId: "urn:x" }, opts(services));
    expect(entries.map((e) => e.planId)).toEqual(["urn:x", "urn:x"]);
  });

  it("takes the succeeded target from resultTarget, the intent target from the input", async () => {
    const { services, entries } = makeServices();
    const op = defineOperation({
      id: "ask",
      description: "a",
      input: z.object({}),
      effect: "read",
      audit: { resultTarget: (r) => ({ answerId: r.answerId }) },
      run: async () => ({ answerId: "a1" }),
    });
    await invokeOperation(createRegistry([op]), "ask", {}, opts(services));
    expect(entries.map((e) => e.target)).toEqual([null, { answerId: "a1" }]);
  });

  it("does not run the operation when the intent entry cannot be written", async () => {
    const { services } = makeServices("allowed");
    let ran = false;
    const op = defineOperation({
      id: "guarded",
      description: "g",
      input: z.object({}),
      effect: "read",
      run: async () => {
        ran = true;
        return {};
      },
    });
    await expect(
      invokeOperation(createRegistry([op]), "guarded", {}, opts(services)),
    ).rejects.toThrow("audit store down");
    expect(ran).toBe(false);
  });

  it("refuses an anonymous actor as refused, audited, without running", async () => {
    const { services, entries } = makeServices();
    const res = await invokeOperation(
      createRegistry([echo]),
      "echo",
      { vmid: 1 },
      {
        ...opts(services),
        actor: { kind: "anonymous" },
      },
    );
    expect(res).toEqual({ kind: "unauthenticated" });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      outcome: "refused",
      actor: { kind: "anonymous" },
      reason: "no agent key on the call",
    });
  });

  it("returns invalid for bad input and unknown-operation for a missing id, auditing neither", async () => {
    const { services, entries } = makeServices();
    const reg = createRegistry([echo]);
    expect((await invokeOperation(reg, "echo", { vmid: "x" }, opts(services))).kind).toBe(
      "invalid",
    );
    expect(await invokeOperation(reg, "nope", {}, opts(services))).toEqual({
      kind: "unknown-operation",
    });
    expect(entries).toEqual([]);
  });

  it("writes via, conversationId and turnId onto every entry of the call, and only then", async () => {
    const { services, entries } = makeServices();
    const reg = createRegistry([echo]);
    await invokeOperation(reg, "echo", { vmid: 1 }, opts(services));
    await invokeOperation(
      reg,
      "echo",
      { vmid: 1 },
      {
        ...opts(services),
        via: "assistant",
        conversationId: "c1",
        turnId: "a1",
      },
    );
    const [plain, plain2, chat, chat2] = entries;
    expect(Object.keys(plain ?? {})).not.toContain("via");
    expect(Object.keys(plain2 ?? {})).not.toContain("turnId");
    for (const e of [chat, chat2]) {
      expect(e).toMatchObject({ via: "assistant", conversationId: "c1", turnId: "a1" });
    }
  });
});

describe("portErrorToolCode", () => {
  it.each([
    ["Unreachable", "unreachable"],
    ["NotFound", "not-found"],
    ["Forbidden", "forbidden"],
    ["Invalid", "bad-input"],
    ["Conflict", "stale-version"],
    ["Exists", "stale-version"],
    ["VersionConflict", "stale-version"],
    ["Unsupported", "unsupported"],
  ] as const)("%s -> %s", (code, expected) => {
    expect(portErrorToolCode(new PortError(code, "x"))).toBe(expected);
  });
});
