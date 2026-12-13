// Spec 132: get_knowledge_graph is a read, offered with the dependency map, scope-cut for lists.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_TOOL_SET,
  GateError,
  OperationRefusal,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const op = () => {
  const o = operationRegistry.get("get_knowledge_graph");
  if (!o) throw new Error("not registered");
  return o;
};

describe("get_knowledge_graph", () => {
  it("is a read that needs the dependency map and audits its focus", () => {
    expect(op().effect).toBe("read");
    expect(op().requires).toEqual({ port: "dependencies", feature: "graph" });
    expect(op().audit?.target?.({ focus: "vm:1", depth: 2, hints: true })).toEqual({
      entity: "vm:1",
    });
    const features = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      dependencies: {} as never,
    });
    expect(
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, features).map((o) => o.id),
    ).toContain("get_knowledge_graph");
  });

  it("defaults depth to 2 and hints to on, and refuses a bad focus", () => {
    expect(op().input.parse({})).toEqual({ depth: 2, hints: true });
    expect(() => op().input.parse({ focus: "nonsense" })).toThrow();
    expect(() => op().input.parse({ focus: "vm:1", depth: 3 })).toThrow();
  });

  it("passes the request to the service", async () => {
    const seen: unknown[] = [];
    const view = { focus: null };
    const out = await op().run(
      {
        services: {
          knowledgeGraph: {
            view: async (r: unknown) => {
              seen.push(r);
              return view;
            },
          },
        } as never,
        actor: operator,
      },
      op().input.parse({ focus: "vm:1" }),
    );
    expect(out).toBe(view);
    expect(seen).toEqual([{ focus: "vm:1", depth: 2, hints: true }]);
  });

  it("turns a gate error into a refusal and refuses without the service", async () => {
    const failing = {
      view: async () => {
        throw new GateError("dependencies.not_found", "no");
      },
    };
    await expect(
      op().run(
        { services: { knowledgeGraph: failing } as never, actor: operator },
        { depth: 2, hints: true },
      ),
    ).rejects.toBeInstanceOf(OperationRefusal);
    await expect(
      op().run({ services: {} as never, actor: operator }, { depth: 2, hints: true }),
    ).rejects.toBeInstanceOf(GateError);
  });
});
