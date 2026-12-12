// Spec 083 D6: search_engine and fetch_engine_item, the assistant's tools on an engine page.
import { describe, expect, it } from "vitest";
import { ASSIST_PROFILES } from "../src/app/assist/profiles.js";
import { createAuditService } from "../src/app/audit-service.js";
import { createContextEngineService } from "../src/app/engines/service.js";
import { operationRegistry } from "../src/app/operations/index.js";
import { invokeOperation } from "../src/app/operations/invoke.js";
import {
  CHAT_BASE_TOOL_SET,
  DEFAULT_AGENT_TOOL_SET,
  portFeatures,
  resolveToolSet,
} from "../src/app/operations/tool-sets.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubSource } from "./support/stub-source.js";

const NOW = new Date("2026-12-10T12:00:00Z");

const setup = (withEngines = true) => {
  const store = createMiniStore();
  const clock = () => NOW;
  const docs = createStubSource({
    name: "docs",
    items: [{ id: "runbook", title: "Backup runbook", content: "Backups run nightly at 02:00." }],
  });
  const other = createStubSource({ name: "notes", items: [{ id: "n", content: "backup" }] });
  const engines = createContextEngineService({
    store,
    clock,
    engines: [
      { name: "docs", adapter: "akashic", port: docs },
      { name: "notes", adapter: "source-mcp", port: other },
    ],
    searchDeadlineMs: 200,
  });
  const services = {
    store,
    audit: createAuditService(store, clock),
    clock,
    ...(withEngines ? { engines } : {}),
  } as unknown as OperationServices;
  const call = (id: string, input: unknown) =>
    invokeOperation(operationRegistry, id, input, {
      services,
      actor: operator,
      surface: "ui",
      via: "assistant",
    });
  return { call, docs, other, services };
};

describe("search_engine and fetch_engine_item", () => {
  it("search runs one engine only and wraps the source text as untrusted", async () => {
    const { call, docs, other } = setup();
    const res = await call("search_engine", { engine: "docs", query: "backup nightly" });
    expect(res.kind).toBe("ok");
    const out = (res as { kind: "ok"; value: Record<string, unknown> }).value;
    expect(out).toMatchObject({ engine: "docs", outcome: "ok", count: 1 });
    expect(out.hits).toMatchObject({ untrusted: true, source: "docs" });
    expect(docs.calls.search).toBe(1);
    expect(other.calls.search).toBe(0);
  });

  it("fetch returns the item as untrusted content, and found=false when gone", async () => {
    const { call } = setup();
    const ok = (await call("fetch_engine_item", { engine: "docs", id: "runbook" })) as {
      value: Record<string, unknown>;
    };
    expect(ok.value).toMatchObject({ found: true, item: { title: "Backup runbook" } });
    expect((ok.value.item as { content: unknown }).content).toMatchObject({ untrusted: true });
    const gone = (await call("fetch_engine_item", { engine: "docs", id: "nope" })) as {
      value: Record<string, unknown>;
    };
    expect(gone.value).toMatchObject({ found: false, item: null });
  });

  it("an unknown engine is a refusal", async () => {
    const { call } = setup();
    const res = await call("search_engine", { engine: "ghost", query: "x" });
    expect(res.kind).toBe("refused");
  });

  it("is read-effect, offered on the engine profile, citable, and absent without an engine", () => {
    for (const id of ["search_engine", "fetch_engine_item"]) {
      const op = operationRegistry.get(id);
      expect(op?.effect).toBe("read");
      expect(op?.evidence).toBeDefined();
      expect(DEFAULT_AGENT_TOOL_SET.operations).toContain(id);
      expect(CHAT_BASE_TOOL_SET.operations).not.toContain(id);
    }
    const profile = ASSIST_PROFILES.find((p) => p.id === "estate.engine");
    expect(profile?.tools).toEqual(["search_engine", "fetch_engine_item"]);
    expect(profile?.suggestions.some((s) => s.prompt.startsWith("Search only this engine"))).toBe(
      true,
    );
    const withE = setup().services;
    const without = setup(false).services;
    const ids = (s: OperationServices) =>
      resolveToolSet(
        operationRegistry,
        DEFAULT_AGENT_TOOL_SET,
        portFeatures({ ...s, hypervisor: { capabilities: () => ({}) } as never }),
      ).map((o) => o.id);
    expect(ids(withE)).toContain("search_engine");
    expect(ids(without)).not.toContain("search_engine");
  });
});
