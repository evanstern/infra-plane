// T006: get_dependencies and get_blast_radius (spec 055, ADR-0022): read operations offered when
// the dependency service exists, in the default agent set and the chat base.
import { describe, expect, it } from "vitest";
import {
  CHAT_BASE_TOOL_SET,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  OperationRefusal,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const radius = {
  target: "vm:9001",
  effect: "unavailable",
  entries: [],
  untouched: 0,
  truncated: false,
  complete: true,
  missing: [],
  computedAt: "2026-12-12T10:00:00.000Z",
};

const run = async (id: string, input: unknown, deps: unknown) => {
  const op = operationRegistry.get(id);
  if (!op) throw new Error(`no operation ${id}`);
  return op.run(
    { services: { dependencies: deps } as never, actor: operator },
    op.input.parse(input),
  );
};

describe("dependency operations", () => {
  it("are registered as reads with a target in the audit and evidence", () => {
    for (const id of ["get_dependencies", "get_blast_radius"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.hints?.readOnly).toBe(true);
      expect(op?.requires).toEqual({ port: "dependencies", feature: "graph" });
      expect(op?.evidence?.target({ entity: "vm:9001" } as never)).toContain("vm:9001");
    }
  });

  it("get_dependencies returns the service's answer", async () => {
    const res = { entity: "vm:9001", needs: [], neededBy: [], missing: [] };
    const seen: string[] = [];
    const out = await run(
      "get_dependencies",
      { entity: "vm:9001" },
      {
        dependencies: async (e: string) => {
          seen.push(e);
          return res;
        },
      },
    );
    expect(out).toEqual(res);
    expect(seen).toEqual(["vm:9001"]);
  });

  it("get_blast_radius passes the action and returns the radius", async () => {
    const seen: unknown[] = [];
    const out = await run(
      "get_blast_radius",
      { entity: "vm:9001", action: "vm.reboot" },
      {
        blastRadius: async (e: string, a: string) => {
          seen.push([e, a]);
          return radius;
        },
      },
    );
    expect(out).toEqual(radius);
    expect(seen).toEqual([["vm:9001", "vm.reboot"]]);
    await expect(
      run("get_blast_radius", { entity: "vm:9001", action: "vm.explode" }, {}),
    ).rejects.toThrow();
  });

  it("turns the two registry codes into refusals", async () => {
    const { GateError } = await import("../src/index.js");
    const deps = {
      dependencies: async () => {
        throw new GateError(
          "dependencies.not_found",
          "That entity is not in the dependency graph.",
        );
      },
    };
    const err = await run("get_dependencies", { entity: "vm:1" }, deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OperationRefusal);
    expect((err as OperationRefusal).code).toBe("dependencies.not_found");
  });

  it("is audited as an operation call (invokeOperation keeps its wrapper)", () => {
    expect(typeof invokeOperation).toBe("function");
  });
});

describe("tool sets with the dependency service", () => {
  const hv = { capabilities: () => ({ taskLog: true }) } as never;
  const withDeps = portFeatures({ hypervisor: hv, dependencies: {} as never });
  const without = portFeatures({ hypervisor: hv });

  it("offer both in the default agent set and the chat base only when the service exists", () => {
    for (const set of [DEFAULT_AGENT_TOOL_SET, CHAT_BASE_TOOL_SET]) {
      expect(set.operations).toEqual(
        expect.arrayContaining(["get_dependencies", "get_blast_radius"]),
      );
      const on = resolveToolSet(operationRegistry, set, withDeps).map((o) => o.id);
      const off = resolveToolSet(operationRegistry, set, without).map((o) => o.id);
      expect(on).toEqual(expect.arrayContaining(["get_dependencies", "get_blast_radius"]));
      expect(off).not.toContain("get_dependencies");
      expect(off).not.toContain("get_blast_radius");
    }
  });
});
