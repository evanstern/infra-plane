// Spec 129: list_discovered_devices is a read operation in the default agent tool set, offered only
// when discovery is configured, and audited as a read.
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  DEFAULT_AGENT_TOOL_SET,
  invokeOperation,
  type OperationServices,
  operationRegistry,
  portFeatures,
  resolveToolSet,
} from "../src/index.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const agent = { kind: "agent", keyId: "k1" } as const;

describe("list_discovered_devices", () => {
  it("is a read operation in the default tool set, offered only with discovery configured", () => {
    const op = operationRegistry.get("list_discovered_devices");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_discovered_devices");
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (on: boolean) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(on ? { discovery: {} as never } : {}) }),
      ).map((o) => o.id);
    expect(ids(false)).not.toContain("list_discovered_devices");
    expect(ids(true)).toContain("list_discovered_devices");
  });

  it("lists the devices, limited by state, and records a read", async () => {
    const entries: AuditInput[] = [];
    const seen: unknown[] = [];
    const services = {
      clock: () => NOW,
      audit: {
        record: async (input: AuditInput) => {
          entries.push(input);
          return input as never;
        },
      },
      discovery: {
        devices: async (f?: unknown) => {
          seen.push(f);
          return [{ key: "02-00-00-00-00-0a", state: "unknown" }];
        },
      },
    } as unknown as OperationServices;
    const res = (await invokeOperation(
      operationRegistry,
      "list_discovered_devices",
      { state: "unknown" },
      { services, actor: agent, surface: "mcp" },
    )) as { kind: string; value: { configured: boolean; devices: unknown[] } };
    expect(res.kind).toBe("ok");
    expect(res.value.devices).toHaveLength(1);
    expect(seen).toEqual([{ state: "unknown" }]);
    expect(entries.every((e) => e.kind === "read")).toBe(true);
    expect(entries.length).toBeGreaterThan(0);
  });
});
