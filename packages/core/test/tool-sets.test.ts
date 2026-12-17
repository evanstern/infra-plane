// T008/T009: tool sets resolve against the registry and the ports' capabilities (spec 037 US3).
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CHAT_BASE_TOOL_SET,
  createRegistry,
  DEFAULT_AGENT_TOOL_SET,
  defineOperation,
  hasFeature,
  INVESTIGATOR_ONLY_OPERATIONS,
  OPERATOR_ONLY_OPERATIONS,
  operationRegistry,
  portFeatures,
  resolveKeyToolSet,
  resolveToolSet,
  type ToolSet,
  toolSets,
} from "../src/index.js";

const op = (id: string, requires?: Parameters<typeof defineOperation>[0]["requires"]) =>
  defineOperation({
    id,
    description: id,
    input: z.object({}),
    effect: "read",
    ...(requires ? { requires } : {}),
    run: async () => ({}),
  });

const features = { hypervisor: { taskLog: true, backups: { list: false, create: true } } };

describe("hasFeature", () => {
  it("follows dotted paths and treats missing or non-true as false", () => {
    expect(hasFeature(features, { port: "hypervisor", feature: "taskLog" })).toBe(true);
    expect(hasFeature(features, { port: "hypervisor", feature: "backups.create" })).toBe(true);
    expect(hasFeature(features, { port: "hypervisor", feature: "backups.list" })).toBe(false);
    expect(hasFeature(features, { port: "hypervisor", feature: "nope.deeper" })).toBe(false);
    expect(hasFeature(features, { port: "llm", feature: "streaming" })).toBe(false);
  });
});

describe("resolveToolSet", () => {
  const a = op("a");
  const b = op("b", { port: "hypervisor", feature: "backups.list" });
  const c = op("c", [
    { port: "hypervisor", feature: "taskLog" },
    { port: "hypervisor", feature: "backups.create" },
  ]);
  const d = op("d", [
    { port: "hypervisor", feature: "taskLog" },
    { port: "hypervisor", feature: "backups.list" },
  ]);
  const registry = createRegistry([a, b, c, d]);

  it("keeps set order, drops unknown ids and unmet requirements", () => {
    const set: ToolSet = { id: "t", operations: ["c", "ghost", "b", "a", "d"] };
    expect(resolveToolSet(registry, set, features).map((o) => o.id)).toEqual(["c", "a"]);
  });

  it("drops an operation when its port is not configured", () => {
    expect(resolveToolSet(registry, { id: "t", operations: ["c"] }, {}).map((o) => o.id)).toEqual(
      [],
    );
  });
});

describe("default agent tool set", () => {
  it("lists every registered operation except the operator-only ones, in registry order", () => {
    expect(DEFAULT_AGENT_TOOL_SET.id).toBe("agent.default");
    expect(OPERATOR_ONLY_OPERATIONS).toEqual([
      "inbox_snooze",
      "inbox_dismiss",
      "inbox_undo",
      "update_service",
      "host_access_set",
      "host_access_disable",
      "host_access_enable",
      "host_access_reset",
      "model_provider_set",
      "model_provider_remove",
      "model_role_set",
      "model_local_only_set",
      "wiki_set",
      "wiki_remove",
      "audit_export_set",
      "audit_export_reset",
      "incident_declare",
      "incident_acknowledge",
      "incident_note_add",
      "incident_note_remove",
      "incident_members_set",
      "incident_plan_link",
      "incident_resolve",
      "incident_reopen",
      "incident_delete",
      "postmortem_edit",
      "postmortem_file",
      "postmortem_unfile",
      "backup_skip_set",
      "backup_skip_remove",
      "set_status_note",
      "clear_status_note",
      "expiry_windows_set",
      "gateway_upstream_set",
      "gateway_upstream_disable",
      "gateway_upstream_enable",
      "gateway_upstream_reset",
      "start_investigation",
      "schedule_create",
      "schedule_update",
      "schedule_pause",
      "schedule_resume",
      "schedule_delete",
      "schedule_run_now",
      "runbook_start_run",
      "runbook_run_step",
      "runbook_skip_step",
      "knowledge_capture_lesson",
      "knowledge_capture_decision",
      "knowledge_undo_capture",
      "forge_open_runbook_change",
      "inbox_open_research",
      "vm_propose",
      "image_open_bump_pr",
      "query_logs_native",
    ]);
    for (const id of OPERATOR_ONLY_OPERATIONS) expect(operationRegistry.get(id)).toBeDefined();
    // `show` is registered for the chat set only; no agent key sees it (spec 039). The `ui`
    // operations are the assist profiles' intents (spec 042); no agent key sees them either.
    expect(DEFAULT_AGENT_TOOL_SET.operations).toEqual(
      operationRegistry.list
        .map((o) => o.id)
        .filter(
          (id) =>
            id !== "show" &&
            !id.startsWith("ui.") &&
            !OPERATOR_ONLY_OPERATIONS.includes(id) &&
            !INVESTIGATOR_ONLY_OPERATIONS.includes(id),
        ),
    );
    // 41 before the four storage operations (spec 060), 45 before the four log operations (spec 061), 51 with list_secrets (spec 057) and list_deploys (spec 058), 52 with host_access_list (spec 064), 53 with list_drift_checks (spec 073), 55 with list_routes and list_dns_records (spec 074), 59 with the four resource, transcode, console and grow operations (spec 062), 60 with gateway_upstreams_list (spec 077), 61 with list_expiry (spec 065), 62 with list_image_updates (spec 075), 64 with vm_preview and list_vm_proposals (spec 076; vm_propose is operator-only), 65 with backup_skip_list (spec 081), plus list_incidents and get_incident (spec 066), 69 with search_engine and fetch_engine_item (spec 083), 70 with storage_rescan (spec 082), 71 with forge_open_fix_pr (spec 117), 74 with runbook_list, runbook_get and runbook_get_run (spec 118), 76 with get_node_resources and get_node_metrics (spec 106), 77 with get_host_housekeeping (spec 110), 78 with list_cert_renewals (spec 111), 81 with docs_index, docs_search and docs_read (spec 096), 83 with knowledge_search and knowledge_fetch (spec 120), 84 with get_knowledge_graph (spec 132), 85 with wiki_list (spec 121; wiki_set and wiki_remove are operator-only), 86 with list_discovered_devices (spec 129), 87 with model_list (spec 122), 88 with get_detector_baseline (spec 130), 89 with audit_export_status (spec 123), 90 with memory_propose (spec 179; offered only with memory configured).
    expect(DEFAULT_AGENT_TOOL_SET.operations).toHaveLength(90);
    expect(toolSets.get("agent.default")).toBe(DEFAULT_AGENT_TOOL_SET);
  });

  it("offers all 40 when the hypervisor has every feature and a runtime, health, catalog, dependency and drift service exist (no alerts), and drops get_task_log without taskLog", () => {
    const full = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
      dependencies: {} as never,
      drift: {} as never,
    });
    expect(resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, full)).toHaveLength(40);
    // The two host hygiene operations (spec 048) need a hygiene service as well.
    const withHygiene = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
      dependencies: {} as never,
      hygiene: {} as never,
    });
    expect(resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, withHygiene)).toHaveLength(41);
    // With the alert and detector services (spec 059) the three alert reads join: 36 (spec 130 adds a fourth).
    const withAlerts = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
      alerts: {} as never,
      detectors: {} as never,
    });
    const withIds = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, withAlerts).map(
      (o) => o.id,
    );
    expect(withIds).toHaveLength(40);
    expect(withIds).toEqual(
      expect.arrayContaining([
        "list_alert_groups",
        "get_alert_group",
        "list_detectors",
        "get_detector_baseline",
      ]),
    );
    // The four log operations (spec 061) need a log service, and draft_log_query a model as well.
    const withLogs = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
      dependencies: {} as never,
      hygiene: {} as never,
      logs: { view: () => ({ nativeQuery: true }), draftAvailable: true } as never,
    });
    expect(
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, withLogs).map((o) => o.id),
    ).toEqual(
      expect.arrayContaining(["query_logs", "count_logs", "log_patterns", "draft_log_query"]),
    );
    expect(resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, withLogs)).toHaveLength(45);
    const off = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: false }) } as never,
    });
    const ids = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, off).map((o) => o.id);
    expect(ids).toHaveLength(27);
    expect(ids).not.toContain("get_task_log");
  });

  it("leaves the three catalog operations out when no catalog is configured, and never offers update_service to an agent", () => {
    const hv = { capabilities: () => ({ taskLog: true }) } as never;
    const withCatalog = portFeatures({
      hypervisor: hv,
      runtime: {} as never,
      health: {} as never,
      catalog: { writable: () => true } as never,
    });
    const without = portFeatures({ hypervisor: hv, runtime: {} as never, health: {} as never });
    const ids = (f: typeof without) =>
      resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, f).map((o) => o.id);
    expect(ids(without)).toHaveLength(33);
    for (const id of ["list_services", "get_service", "get_coverage"]) {
      expect(ids(without)).not.toContain(id);
      expect(ids(withCatalog)).toContain(id);
    }
    expect(ids(withCatalog)).not.toContain("update_service");
  });

  it("leaves the two health operations out when no health service exists", () => {
    const none = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
      runtime: {} as never,
    });
    const ids = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, none).map((o) => o.id);
    expect(ids).toHaveLength(31);
    expect(ids).not.toContain("get_health_report");
    expect(ids).not.toContain("get_entity_health");
  });

  it("leaves the three runtime operations out when no runtime is configured (ADR-0022 point 4)", () => {
    const none = portFeatures({
      hypervisor: { capabilities: () => ({ taskLog: true }) } as never,
    });
    const ids = resolveToolSet(operationRegistry, DEFAULT_AGENT_TOOL_SET, none).map((o) => o.id);
    expect(ids).toHaveLength(28);
    for (const id of ["list_runtime_hosts", "get_stack", "get_workload_logs"]) {
      expect(ids).not.toContain(id);
      expect(operationRegistry.get(id)?.effect).toBe("read");
    }
  });
});

describe("resolveKeyToolSet", () => {
  const full = { hypervisor: { taskLog: true } };
  it("null and undefined mean the default set", () => {
    for (const id of [null, undefined]) {
      const r = resolveKeyToolSet(operationRegistry, id, full);
      expect(r.operations).toHaveLength(28);
      expect(r.warning).toBeUndefined();
      expect(r.registry.get("whoami")).toBeDefined();
    }
  });

  it("an unknown id gives an empty set and a warning", () => {
    const r = resolveKeyToolSet(operationRegistry, "agent.nope", full);
    expect(r.operations).toEqual([]);
    expect(r.registry.list).toEqual([]);
    expect(r.warning).toContain("agent.nope");
  });
});

describe("chat.base (spec 038 FR-004, FR-005)", () => {
  const all = { hypervisor: { taskLog: true } };

  it("holds the read operations over live state, plan_change, show, then the docs and knowledge tools", () => {
    expect(CHAT_BASE_TOOL_SET.id).toBe("chat.base");
    expect(CHAT_BASE_TOOL_SET.operations).toEqual([
      "list_nodes",
      "list_vms",
      "get_vm",
      "list_snapshots",
      "get_task_log",
      "list_plans",
      "get_plan",
      "list_backups",
      "get_backup_subject",
      "get_dependencies",
      "get_blast_radius",
      "plan_change",
      "show",
      // The help wiki (spec 096 D4), offered only when a wiki is configured.
      "docs_index",
      "docs_search",
      "docs_read",
      // The knowledge sources (spec 120), offered only when one is configured.
      "knowledge_search",
      "knowledge_fetch",
      // A pending note for the operator to accept (spec 179), offered only with memory configured.
      "memory_propose",
    ]);
  });

  it("is read-only except plan_change: no Q&A, audit, apply or other write call", () => {
    const ops = resolveToolSet(operationRegistry, CHAT_BASE_TOOL_SET, all);
    expect(ops).toHaveLength(11);
    for (const o of ops) expect(o.effect).toBe(o.id === "plan_change" ? "change" : "read");
    for (const banned of [
      "apply_change",
      "ask_question",
      "get_answer",
      "query_audit",
      "verify_audit",
      "whoami",
    ]) {
      expect(CHAT_BASE_TOOL_SET.operations).not.toContain(banned);
    }
  });

  it("is not a set an agent key can name", () => {
    expect(toolSets.has("chat.base")).toBe(false);
  });

  it("drops get_task_log when the hypervisor has no task log", () => {
    const ids = resolveToolSet(operationRegistry, CHAT_BASE_TOOL_SET, {
      hypervisor: { taskLog: false },
    }).map((o) => o.id);
    expect(ids).not.toContain("get_task_log");
    expect(ids).toHaveLength(10);
  });

  it("every operation says how its result is titled; as-of reads the result when it has a time", () => {
    for (const o of resolveToolSet(operationRegistry, CHAT_BASE_TOOL_SET, all)) {
      // `show` reads nothing; it is not a source, so it has no evidence.
      if (o.id !== "show") expect(o.evidence, o.id).toBeDefined();
      else expect(o.evidence).toBeUndefined();
    }
    const get = (id: string) => operationRegistry.get(id)?.evidence;
    expect(get("get_vm")?.target({ vmid: 100 })).toBe("vm 100");
    expect(get("list_vms")?.target({})).toBe("all VMs");
    expect(get("list_nodes")?.asOf?.({ confirmedAt: "2026-01-01T00:00:00.000Z" })).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });
});
