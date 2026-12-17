// Tool sets (ADR-0022 decisions 4 and 12, spec 037 US3): a named, ordered list of operation ids
// that a surface offers to one caller. resolveToolSet turns a set into the operations actually
// available right now: unknown ids drop out, and so does every operation whose `requires` names a
// port feature the configured adapter does not have.

import { isExtEntry } from "@infra-plane/contracts";
import { createRegistry, type OperationRegistry } from "./registry.js";
import type { AnyOperation, OperationServices, Requirement } from "./types.js";

export interface ToolSet {
  readonly id: string;
  readonly operations: readonly string[];
}

/** Every operation an agent key sees today, in the order tools/list has always shown them. */
export const DEFAULT_AGENT_TOOL_SET: ToolSet = {
  id: "agent.default",
  operations: [
    "whoami",
    "list_nodes",
    "list_vms",
    "get_vm",
    "plan_change",
    "get_vm_resources",
    "get_vm_metrics",
    "get_rightsizing_hints",
    "propose_disk_grow",
    "get_node_resources",
    "get_node_metrics",
    "get_plan",
    "apply_change",
    "get_task_log",
    "list_plans",
    "list_snapshots",
    "list_backups",
    "get_backup_subject",
    "list_runtime_hosts",
    "get_stack",
    "get_workload_logs",
    "query_logs",
    "count_logs",
    "log_patterns",
    "draft_log_query",
    "get_health_report",
    "get_entity_health",
    "list_storage",
    "storage_rescan",
    "get_share",
    "get_storage_forecast",
    "propose_remount",
    "get_drift",
    "list_drift_checks",
    "list_secrets",
    "get_host_hygiene",
    "get_host_housekeeping",
    "list_host_hygiene",
    "host_access_list",
    // Offered only with a model file (spec 122), so other deployments keep their tool list.
    "model_list",
    "backup_skip_list",
    "list_expiry",
    "list_cert_renewals",
    "list_discovered_devices",
    "gateway_upstreams_list",
    "list_drills",
    "list_deploys",
    "list_routes",
    "list_dns_records",
    "vm_preview",
    "list_vm_proposals",
    "list_image_updates",
    "query_audit",
    "verify_audit",
    "ask_question",
    "get_answer",
    "get_answer_freshness",
    "list_conversations",
    "get_conversation",
    // One engine, one call (spec 083); offered only with an engine configured.
    "search_engine",
    "fetch_engine_item",
    "list_services",
    "get_service",
    "get_coverage",
    "list_timeline",
    "get_dependencies",
    "get_blast_radius",
    // The map around an entity with the documents about it (spec 132).
    "get_knowledge_graph",
    "inbox_list",
    "inbox_item",
    "list_alert_groups",
    "get_alert_group",
    "list_detectors",
    "get_detector_baseline",
    "list_incidents",
    "get_incident",
    "schedule_list",
    "schedule_runs",
    // Opens a draft fix pull request (spec 117); refused when IP_AGENT_PR_REPOS is unset.
    "forge_open_fix_pr",
    // Runbooks and their runs (spec 118 D7): agents read; only an operator runs.
    "runbook_list",
    "runbook_get",
    "runbook_get_run",
    // The app's help wiki (spec 096 D4); offered only when a wiki is configured.
    "docs_index",
    "docs_search",
    "docs_read",
    // Which wikis the docs tools read (spec 121).
    "wiki_list",
    // Where the audit log is pushed as spans; offered once an export is configured (spec 123).
    "audit_export_status",
    // Searches the knowledge sources with the assistant's own query (spec 120).
    "knowledge_search",
    "knowledge_fetch",
    // Files a pending note for an operator to accept; offered only with memory configured (spec 179).
    "memory_propose",
  ],
};

/**
 * Operations only the investigator's key is offered (spec 053 D1, D4, D5): not in the default
 * agent set, and not in any chat set. `report_hypothesis` is a `record` operation the agent
 * itself performs, on its own open run; it is the one record write an agent key can make.
 */
export const INVESTIGATOR_ONLY_OPERATIONS: readonly string[] = [
  "find_runbook",
  "get_document",
  "report_hypothesis",
];

/**
 * The investigator's agent set (spec 053 D1): every `read` operation of the default set, plus
 * `plan_change` (it may propose a plan, never apply one), and the three investigation tools.
 * No `apply_change`, no inbox or catalog writes: the only record it can write is a hypothesis on
 * its own open run. A runtime added with the investigator role gets a key with this set.
 */
export const INVESTIGATOR_TOOL_SET: ToolSet = {
  id: "agent.investigator",
  operations: [
    ...DEFAULT_AGENT_TOOL_SET.operations.filter((id) => id !== "apply_change"),
    ...INVESTIGATOR_ONLY_OPERATIONS,
  ],
};

/**
 * Registered operations the default agent set leaves out on purpose: record operations an
 * operator performs through the web app and API, not an agent through a key. Spec 034 keeps
 * agents read-only on the Inbox until the agent write posture is decided (TASK-93, TASK-94).
 */
export const OPERATOR_ONLY_OPERATIONS: readonly string[] = [
  "inbox_snooze",
  "inbox_dismiss",
  "inbox_undo",
  // The service catalog write (spec 046): an operator edits an entry through the web form.
  "update_service",
  // Host access (spec 064): an operator edits how infra-plane logs in to hosts.
  "host_access_set",
  "host_access_disable",
  "host_access_enable",
  "host_access_reset",
  // Model providers and roles (spec 122): an operator edits which model does which job.
  "model_provider_set",
  "model_provider_remove",
  "model_role_set",
  "model_local_only_set",
  // Configured wikis (spec 121): an operator edits which wikis the docs tools read.
  "wiki_set",
  "wiki_remove",
  // The audit span push (spec 123, ADR-0111): an operator sets where the audit log is sent.
  "audit_export_set",
  "audit_export_reset",
  // Incidents (spec 066 D6, SC-004): an operator declares, acknowledges, notes, resolves, edits
  // and files; no agent key changes an incident. `incident_note_remove`, `incident_delete` and
  // `postmortem_unfile` are the inverses the Undo of a note, a declaration and a filing call.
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
  // Backup skip list (spec 081): an operator edits which disks a VM backup skips.
  "backup_skip_set",
  "backup_skip_remove",
  // Household status notes (spec 133): an operator writes the line the household page shows.
  "set_status_note",
  "clear_status_note",
  // Expiry windows (spec 065): an operator tunes when an item is noticed and when a push goes out.
  "expiry_windows_set",
  // MCP gateway (spec 077): an operator edits which servers sit behind the gateway.
  "gateway_upstream_set",
  "gateway_upstream_disable",
  "gateway_upstream_enable",
  "gateway_upstream_reset",
  // Starts an agent run (spec 053 D3): an operator's decision, confirmed in chat or pressed on an
  // inbox item. No agent key starts a run, the investigator's included.
  "start_investigation",
  "schedule_create",
  "schedule_update",
  "schedule_pause",
  "schedule_resume",
  "schedule_delete",
  "schedule_run_now",
  // Executable runbooks (spec 118 D7): an operator starts, steps and skips a run; an agent
  // running a runbook is a later card.
  "runbook_start_run",
  "runbook_run_step",
  "runbook_skip_step",
  // Knowledge capture (spec 072, ADR-0051): the operator confirms the exact entry or the diff.
  // The forge's review is the gate for a runbook change; no agent key writes knowledge.
  "knowledge_capture_lesson",
  "knowledge_capture_decision",
  "knowledge_undo_capture",
  "forge_open_runbook_change",
  "inbox_open_research",
  // Opens the draft pull request of a new VM (spec 076): the operator confirms the diff and the plan.
  "vm_propose",
  // A bump pull request (spec 075): the operator confirms the diff; the forge's review is the gate.
  "image_open_bump_pr",
  // A native query (the store's own language) is harder to bound than a neutral one (spec 061 R7):
  // the operator runs it through the web app; no agent key is offered it.
  "query_logs_native",
];

/**
 * The chat tool set (spec 038 FR-004, spec 040): the read operations over live state, and
 * `plan_change`, which only proposes a plan. Nothing that applies, asks or audits; `apply_change`
 * is in no chat set and the tool phase refuses it by id and by effect (ADR-0022 item 7). Fixed
 * for a turn. Not in `toolSets`: no agent key names it.
 */
export const CHAT_BASE_TOOL_SET: ToolSet = {
  id: "chat.base",
  operations: [
    "list_nodes",
    "list_vms",
    "get_vm",
    "list_snapshots",
    "get_task_log",
    "list_plans",
    "get_plan",
    "list_backups",
    "get_backup_subject",
    // What an action on an entity takes with it (spec 055).
    "get_dependencies",
    "get_blast_radius",
    // Proposes a plan the operator approves (spec 040); the plan block shows itself.
    "plan_change",
    // After the reads, so a model sees the handle it can show (spec 039).
    "show",
    // The app's help wiki (spec 096 D4); offered only when a wiki is configured.
    "docs_index",
    "docs_search",
    "docs_read",
    // The knowledge sources, searched with the assistant's own query (spec 120).
    "knowledge_search",
    "knowledge_fetch",
    // Offered only with memory configured (spec 179); the operator accepts or drops each note.
    "memory_propose",
  ],
};

/** The tool sets a key can name. */
export const toolSets: ReadonlyMap<string, ToolSet> = new Map([
  [DEFAULT_AGENT_TOOL_SET.id, DEFAULT_AGENT_TOOL_SET],
  [INVESTIGATOR_TOOL_SET.id, INVESTIGATOR_TOOL_SET],
]);

/** Port name to that port's `capabilities()` object. */
export type PortFeatures = Readonly<Record<string, unknown>>;

/** The features of the ports the services hold. */
export const portFeatures = (
  services: Pick<OperationServices, "hypervisor"> &
    Partial<
      Pick<
        OperationServices,
        | "runtime"
        | "health"
        | "catalog"
        | "storage"
        | "housekeeping"
        | "dependencies"
        | "hygiene"
        | "hostAccess"
        | "models"
        | "incidents"
        | "backupSkip"
        | "statusNotes"
        | "expiry"
        | "certRenewal"
        | "discovery"
        | "gateway"
        | "gatewayAdmin"
        | "alerts"
        | "detectors"
        | "drills"
        | "drift"
        | "driftChecks"
        | "logs"
        | "secrets"
        | "deploys"
        | "network"
        | "provisioning"
        | "imageUpdates"
        | "engines"
        | "wikis"
        | "wikiConfig"
        | "auditExport"
        | "knowledge"
        | "memory"
      >
    >,
): PortFeatures => ({
  hypervisor: services.hypervisor.capabilities(),
  // The runtime "port" is present when the inventory service exists, i.e. hosts are configured.
  ...(services.runtime ? { runtime: { hosts: true } } : {}),
  // The health service exists when a health source or a runtime host is configured (spec 045).
  ...(services.health ? { health: { sources: true } } : {}),
  // The storage service exists when storage is configured; `remount` says a probe can remount (spec 060).
  ...(services.storage
    ? {
        storage: {
          configured: true,
          remount: services.storage.probes().some((p) => p.remount),
        },
      }
    : {}),
  // The housekeeping service exists when IP_HOUSEKEEPING is set (spec 110).
  ...(services.housekeeping ? { housekeeping: { configured: true } } : {}),
  // The drift service exists when a desired-state source is configured (spec 056).
  ...(services.drift ? { drift: { sources: true } } : {}),
  // The drift-check service exists when a desired-state source or an IaC workspace is configured (spec 073).
  ...(services.driftChecks ? { driftChecks: { configured: true } } : {}),
  // The secrets service exists when a secret source is configured (spec 057).
  ...(services.secrets ? { secrets: { sources: true } } : {}),
  // The dependency service exists whenever the hypervisor is configured (spec 055).
  ...(services.dependencies ? { dependencies: { graph: true } } : {}),
  // The alert and detector services exist when alerts are configured (spec 059).
  ...(services.alerts ? { alerts: { groups: true } } : {}),
  ...(services.detectors ? { detectors: { list: true } } : {}),
  // The hygiene service exists when a host-facts source is configured (spec 048).
  ...(services.hygiene ? { hygiene: { hosts: true } } : {}),
  // Host access exists with hygiene; `write` is false under the demo (spec 064).
  ...(services.hostAccess
    ? { hostAccess: { configured: true, write: !services.hostAccess.readOnly } }
    : {}),
  // The model service exists when an LLM is configured; `file` says a model file is the baseline (spec 122).
  ...(services.models
    ? { models: { configured: true, file: services.models.fromFile, write: true } }
    : {}),
  // The incident service exists whenever the record store does (spec 066).
  ...(services.incidents ? { incidents: { configured: true } } : {}),
  // The skip list exists on the server whatever the hypervisor (spec 081).
  ...(services.backupSkip ? { backupSkip: { configured: true } } : {}),
  // Status notes exist on the server whatever the catalog (spec 133).
  ...(services.statusNotes ? { statusNotes: { configured: true } } : {}),
  // The expiry service exists when an expiry source is configured (spec 065).
  ...(services.expiry ? { expiry: { configured: true } } : {}),
  // Certificate renewal is configured with IP_CERT_RENEWAL (spec 111).
  ...(services.certRenewal ? { certRenewal: { configured: true } } : {}),
  // Discovery is configured with IP_DISCOVERY_FILE (spec 129).
  ...(services.discovery ? { discovery: { configured: true } } : {}),
  // The log service exists when a log store is configured; `native` and `draft` say what it can do (spec 061).
  ...(services.logs
    ? {
        logs: {
          configured: true,
          native: services.logs.view().nativeQuery,
          draft: services.logs.draftAvailable,
        },
      }
    : {}),
  // The deploy service exists when deploy runners are configured (spec 058).
  ...(services.deploys ? { deploys: { configured: true } } : {}),
  // The gateway exists on the server; writes are always open (the demo's server is editable too).
  ...(services.gatewayAdmin ? { gateway: { configured: true, write: true } } : {}),
  // The network service exists when a proxy or DNS instance is configured (spec 074).
  ...(services.network ? { network: { configured: true } } : {}),
  // The provisioning service exists when a profile is configured (spec 076).
  ...(services.provisioning ? { provisioning: { configured: true } } : {}),
  // The image-updates service exists when an image-update source is configured (spec 075).
  ...(services.imageUpdates ? { imageUpdates: { configured: true } } : {}),
  // The engine service exists when an external context engine is configured (spec 082).
  ...(services.engines ? { engines: { configured: services.engines.names().length > 0 } } : {}),
  // The docs tools exist when at least one wiki is configured (spec 096).
  ...(services.wikis && services.wikis.size > 0 ? { wikis: { configured: true } } : {}),
  // The wiki settings exist whenever the record store does; `configured` says a wiki besides the
  // bundled one is set, which is when agents are offered wiki_list (spec 121).
  ...(services.wikiConfig
    ? { wikiConfig: { configured: services.wikiConfig.configured(), write: true } }
    : {}),
  // The audit export settings exist whenever the record store does; `configured` says the file or
  // the app holds settings, which is when agents are offered audit_export_status (spec 123).
  ...(services.auditExport
    ? { auditExport: { configured: services.auditExport.configured(), write: true } }
    : {}),
  // The knowledge tools exist when at least one knowledge source is configured (spec 120).
  ...(services.knowledge && services.knowledge.names().length > 0
    ? { knowledge: { configured: true } }
    : {}),
  // The memory service exists when IP_MEMORY names an adapter (spec 179).
  ...(services.memory ? { memory: { configured: true } } : {}),
  // The drill service exists when restore drills are configured (spec 049).
  ...(services.drills ? { drill: { configured: true } } : {}),
  // The catalog service exists when a catalog is configured; `write` says its adapter can write (spec 046).
  ...(services.catalog
    ? { catalog: { configured: true, write: services.catalog.writable() } }
    : {}),
});

/** True when the dotted path resolves to `true` in that port's capabilities; missing is false. */
export const hasFeature = (features: PortFeatures, req: Requirement): boolean => {
  let node: unknown = features[req.port];
  for (const part of req.feature.split(".")) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, part)) return false;
    node = (node as Record<string, unknown>)[part];
  }
  return node === true;
};

const requirementsOf = (op: AnyOperation): readonly Requirement[] => {
  const r = op.requires as Requirement | readonly Requirement[] | undefined;
  if (r === undefined) return [];
  return "port" in r ? [r] : r;
};

/** The set's operations, in set order, without unknown ids and without unmet requirements. */
export const resolveToolSet = (
  registry: OperationRegistry,
  set: ToolSet,
  features: PortFeatures,
): AnyOperation[] => {
  const out: AnyOperation[] = [];
  for (const id of set.operations) {
    const op = registry.get(id);
    if (op && requirementsOf(op).every((r) => hasFeature(features, r))) out.push(op);
  }
  return out;
};

/**
 * A key's tool-set id may carry pass-through entries after a `+` (spec 078 D3):
 * `agent.default+ext:*` or `agent.default+ext:demo+ext:ops`. The part before the first `+` is a
 * named set (empty: the default agent set); each `ext:` entry names a server or `*`.
 */
export const parseToolSetId = (
  id: string,
): {
  readonly base: string | null;
  readonly ext: "*" | string[] | null;
  readonly bad: string | null;
} => {
  const [head = "", ...rest] = id.split("+");
  const entries = rest.filter((e) => e !== "");
  const bad = entries.find((e) => !isExtEntry(e)) ?? null;
  const names = entries.filter(isExtEntry).map((e) => e.slice("ext:".length));
  const ext = names.length === 0 ? null : names.includes("*") ? "*" : [...new Set(names)];
  return { base: head === "" ? null : head, ext, bad };
};

/** The tool-set id for a key with these `ext:` entries; null (the default set) when there are none. */
export const toolSetIdWithExt = (entries: readonly string[]): string | null =>
  entries.length === 0 ? null : [DEFAULT_AGENT_TOOL_SET.id, ...new Set(entries)].join("+");

export interface KeyToolSetResolution {
  /** Servers whose offered tools join the set (`ext:*` or `ext:<server>`); absent: none (spec 078). */
  readonly ext?: "*" | readonly string[];
  /** The operations offered; a registry restricted to them, for invoking. */
  readonly operations: AnyOperation[];
  readonly registry: OperationRegistry;
  /** Set when the key names a tool set that does not exist (the key then sees no tools). */
  readonly warning?: string;
}

/** A key's tool set: null means the default agent set; an unknown id means no tools plus a warning. */
export const resolveKeyToolSet = (
  registry: OperationRegistry,
  toolSetId: string | null | undefined,
  features: PortFeatures,
  catalog: ReadonlyMap<string, ToolSet> = toolSets,
): KeyToolSetResolution => {
  const parsed = toolSetId == null ? null : parseToolSetId(toolSetId);
  const set =
    parsed === null || parsed.base === null ? DEFAULT_AGENT_TOOL_SET : catalog.get(parsed.base);
  if (!set || parsed?.bad) {
    return {
      operations: [],
      registry: createRegistry([]),
      warning: `agent key names unknown tool set "${toolSetId}"; offering no tools`,
    };
  }
  const operations = resolveToolSet(registry, set, features);
  return {
    operations,
    registry: createRegistry(operations),
    ...(parsed?.ext ? { ext: parsed.ext } : {}),
  };
};
