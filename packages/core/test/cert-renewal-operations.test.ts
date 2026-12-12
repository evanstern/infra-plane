// Spec 111 R7: list_cert_renewals is a read operation in the default agent tool set, offered only
// when a renewal port is configured; it shows the declared entries and nothing about any host.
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
import { createStubCertRenewal } from "./support/stub-cert-renewal.js";
import { certItem, createStubExpiry } from "./support/stub-expiry.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const agent = { kind: "agent", keyId: "k1" } as const;

const setup = () => {
  const entries: AuditInput[] = [];
  const src = createStubExpiry("tls-a", [certItem("tls-a", "www.example.internal", NOW)]);
  const certRenewal = createStubCertRenewal(
    src,
    { id: "www", item: "tls-a:certificate:www.example.internal:443", reload: null },
    NOW,
  );
  const services = {
    clock: () => NOW,
    audit: {
      record: async (input: AuditInput) => {
        entries.push(input);
        return input as never;
      },
    },
    certRenewal,
  } as unknown as OperationServices;
  const call = (input: unknown) =>
    invokeOperation(operationRegistry, "list_cert_renewals", input, {
      services,
      actor: agent,
      surface: "mcp",
    });
  return { call, entries };
};

describe("list_cert_renewals", () => {
  it("is a read operation in the default tool set, offered only with a renewal port", () => {
    const op = operationRegistry.get("list_cert_renewals");
    expect(op?.effect).toBe("read");
    expect(op?.hints?.readOnly).toBe(true);
    expect(DEFAULT_AGENT_TOOL_SET.operations).toContain("list_cert_renewals");
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const ids = (with_: boolean) =>
      resolveToolSet(
        operationRegistry,
        { id: "all", operations: operationRegistry.list.map((o) => o.id) },
        portFeatures({ hypervisor: hv, ...(with_ ? { certRenewal: {} as never } : {}) }),
      ).map((o) => o.id);
    expect(ids(false)).not.toContain("list_cert_renewals");
    expect(ids(true)).toContain("list_cert_renewals");
  });

  it("lists the entries with their quoted commands, and filters by item", async () => {
    const { call, entries } = setup();
    const res = (await call({})) as {
      kind: string;
      value: { renewals: Record<string, unknown>[] };
    };
    expect(res.kind).toBe("ok");
    expect(res.value.renewals).toEqual([
      {
        id: "www",
        item: "tls-a:certificate:www.example.internal:443",
        host: "vm:101",
        account: "runbook",
        renew: "'certbot' 'renew'",
        reload: null,
        timeoutSec: 120,
        kind: "stub",
      },
    ]);
    const none = (await call({ item: "other" })) as unknown as { value: { renewals: unknown[] } };
    expect(none.value.renewals).toEqual([]);
    expect(entries.length).toBeGreaterThan(0);
  });
});
