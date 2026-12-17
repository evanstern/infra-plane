// A Q&A turn with the chat tool phase over the stub hypervisor, shared by the display tests.
import { createAuditService } from "../../src/app/audit-service.js";
import { createGate } from "../../src/app/gate.js";
import { createInventoryService } from "../../src/app/inventory.js";
import {
  type OperationRegistry,
  type OperationServices,
  operationRegistry,
  type ToolSet,
} from "../../src/app/operations/index.js";
import type { QaOptions } from "../../src/app/qa.js";
import type { AuditEntry } from "../../src/domain/audit.js";
import type { ToolCompletion } from "../../src/ports/llm-provider.js";
import { makeQa } from "./qa-harness.js";
import { createStubHypervisor } from "./stub-hypervisor.js";

export interface ToolTurnOptions {
  /** Batch n is the model's n-th tool reply; after the last, "done". */
  readonly script: readonly ToolCompletion[];
  /** Answer sentences, given the prompt. Default: cites every live handle once. */
  readonly answer?: (messages: readonly { content: string }[]) => string[];
  /** A registry and a set other than the production ones (spec 040: test-only record operations). */
  readonly registry?: OperationRegistry;
  readonly toolSet?: ToolSet;
  /** Further services the operations read (spec 042: an inbox, a timeline). */
  readonly extraServices?: Record<string, unknown>;
  /** Replaces the harness's context sources (spec 094: a note that denies an action). */
  readonly sources?: QaOptions["sources"];
  /** The guard (spec 173): screens the turn's stages. */
  readonly guard?: QaOptions["guard"];
}

export const callsOf = (...calls: { name: string; arguments: unknown }[]): ToolCompletion => ({
  kind: "calls",
  calls: calls.map((c, i) => ({ id: `call-${i + 1}-${c.name}`, ...c })),
});

export const setupToolTurn = (opts: ToolTurnOptions) => {
  const hv = createStubHypervisor();
  hv.patchVm(101, { name: "vm-example-01" });
  const answer =
    opts.answer ??
    ((messages) => {
      const text = messages.map((m) => m.content).join("\n");
      const h = /\[(S\d+)\] kind=live/.exec(text)?.[1];
      return h ? [`The VM is known [${h}].`] : ["NO_SUPPORTED_ANSWER"];
    });
  let services: OperationServices | null = null;
  const tools: Partial<QaOptions> = {
    ...(opts.sources ? { sources: opts.sources } : {}),
    ...(opts.guard ? { guard: opts.guard } : {}),
    tools: {
      registry: opts.registry ?? operationRegistry,
      ...(opts.toolSet ? { toolSet: opts.toolSet } : {}),
      services: () => {
        if (!services) throw new Error("services not built");
        return services;
      },
    },
  };
  const h = makeQa(
    { answer, tools: (_r: unknown, n: number) => opts.script[n] ?? { kind: "done" } },
    tools,
  );
  const audit = createAuditService(h.store, () => new Date());
  const inventory = createInventoryService(hv, {
    clock: () => new Date(),
    setTimer: () => 0,
    clearTimer: () => undefined,
  });
  const gate = createGate({
    store: h.store,
    hypervisor: hv,
    audit,
    clock: () => new Date(),
    adapter: "stub",
    pollMs: 1,
  });
  services = {
    store: h.store,
    hypervisor: hv,
    audit,
    clock: () => new Date(),
    inventory,
    qaService: h.qa,
    gate,
    ...(opts.extraServices ?? {}),
  } as unknown as OperationServices;
  const auditEntries = async () =>
    (await h.store.query<AuditEntry>("audit", {}, { limit: 100 })).items.sort(
      (a, b) => a.seq - b.seq,
    );
  return { h, hv, services, gate, auditEntries };
};
