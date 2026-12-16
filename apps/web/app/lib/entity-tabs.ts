// Entity tabs (spec 032 D4, SPEC 7.2): one ordered list per entity kind.
//
// HOW A CARD ADDS A TAB
//   1. Add one entry to the kind's list below, at the position SPEC 7.2 gives the tab. The list
//      order is the tab order; `path` is the segment after the entity's address ("" for the
//      Overview, which is the index route).
//   2. Add one child route under that entity in `app/routes.ts` and its route module.
//   3. If the tab can be empty, have the entity layout's loader include the tab's id in `tabs`
//      only when the entity has something to show there. The frame hides ids that are missing.
// Nothing in the shell, the header or the frame changes.

export type EntityKind = "node" | "vm" | "stack" | "service" | "share" | "engine" | "device";

export interface EntityTab {
  id: string;
  label: string;
  /** The segment after the entity's address; empty for the Overview (the index route). */
  path: string;
}

export const ENTITY_TABS: Record<EntityKind, readonly EntityTab[]> = {
  node: [
    { id: "overview", label: "Overview", path: "" },
    { id: "health", label: "Health", path: "health" },
    // Spec 106: shown only when the hypervisor adapter reports node history.
    { id: "resources", label: "Resources", path: "resources" },
    { id: "changes", label: "Changes", path: "changes" },
    // Spec 061: only when a log store is configured.
    { id: "logs", label: "Logs", path: "logs" },
  ],
  vm: [
    { id: "overview", label: "Overview", path: "" },
    { id: "backups", label: "Backups", path: "backups" },
    { id: "snapshots", label: "Snapshots", path: "snapshots" },
    // Spec 062: shown only when the hypervisor adapter reports resources.
    { id: "resources", label: "Resources", path: "resources" },
    { id: "health", label: "Health", path: "health" },
    { id: "changes", label: "Changes", path: "changes" },
    // Spec 061: only when a log store is configured.
    { id: "logs", label: "Logs", path: "logs" },
    // Spec 118: only when a runbook exists; Run starts one with this VM as `entity`.
    { id: "docs", label: "Docs", path: "docs" },
  ],
  // SPEC 7.2: Overview, Health, Changes (the timeline filtered to the stack), then Logs.
  stack: [
    { id: "overview", label: "Overview", path: "" },
    { id: "health", label: "Health", path: "health" },
    { id: "changes", label: "Changes", path: "changes" },
    { id: "dependencies", label: "Dependencies", path: "dependencies" },
    { id: "secrets", label: "Secrets", path: "secrets" },
    { id: "logs", label: "Logs", path: "logs" },
  ],
  // SPEC 7.2 (spec 046): Overview, Backups, Health, Changes, Logs, Docs; each only with content.
  service: [
    { id: "overview", label: "Overview", path: "" },
    { id: "backups", label: "Backups", path: "backups" },
    { id: "health", label: "Health", path: "health" },
    { id: "changes", label: "Changes", path: "changes" },
    { id: "dependencies", label: "Dependencies", path: "dependencies" },
    { id: "secrets", label: "Secrets", path: "secrets" },
    // Spec 074: only on the service a proxy or DNS instance is mapped to.
    { id: "routes", label: "Routes", path: "routes" },
    { id: "dns-records", label: "DNS records", path: "dns-records" },
    { id: "logs", label: "Logs", path: "logs" },
    { id: "docs", label: "Docs", path: "docs" },
  ],
  // Spec 060: Overview, Health, Dependencies (TASK-47 fills it), Changes.
  share: [
    { id: "overview", label: "Overview", path: "" },
    { id: "health", label: "Health", path: "health" },
    { id: "dependencies", label: "Dependencies", path: "dependencies" },
    { id: "changes", label: "Changes", path: "changes" },
  ],
  // Spec 082 (SPEC 7.4): Overview, Corpus, Retrieval, Health, Changes, Settings. Overview,
  // Retrieval (spec 084), Health and Changes (spec 085) are built; TASK-141 Settings, each by one
  // entry here, and Corpus follows the adapter's own report (TASK-143).
  engine: [
    { id: "overview", label: "Overview", path: "" },
    { id: "retrieval", label: "Retrieval", path: "retrieval" },
    { id: "health", label: "Health", path: "health" },
    { id: "changes", label: "Changes", path: "changes" },
  ],
  // Spec 129: a device discovery found. One tab for now: the Overview (identity, sources, Adopt and
  // Ignore). History of a device is its Timeline rows, reached from the Timeline page.
  device: [{ id: "overview", label: "Overview", path: "" }],
};

/** The tabs to show, in list order: those whose id the entity's loader reported as having content. */
export function visibleTabs(kind: EntityKind, shown: readonly string[]): EntityTab[] {
  return ENTITY_TABS[kind].filter((t) => shown.includes(t.id));
}

// Spec 156 (TASK-186): the most used tabs per kind, in display order. Every other tab the entity
// shows goes under the More menu, in `ENTITY_TABS` order. A kind with five tabs or fewer has no More.
export const PRIMARY_TABS: Record<EntityKind, readonly string[]> = {
  node: ["overview", "health", "resources", "changes", "logs"],
  vm: ["overview", "backups", "snapshots", "changes", "health"],
  stack: ["overview", "changes", "health", "logs"],
  service: ["overview", "backups", "health", "changes", "logs"],
  share: ["overview", "health", "dependencies", "changes"],
  engine: ["overview", "retrieval", "health", "changes"],
  device: ["overview"],
};

/**
 * The shown tabs split into the primary row and the More menu. Both are filtered by `shown` as
 * `visibleTabs` is: a tab with nothing behind it stays hidden, and a hidden primary tab is not
 * replaced from More. Primary follows `PRIMARY_TABS` order; More follows `ENTITY_TABS` order.
 */
export function splitTabs(
  kind: EntityKind,
  shown: readonly string[],
): { primary: EntityTab[]; more: EntityTab[] } {
  const visible = visibleTabs(kind, shown);
  const ids = PRIMARY_TABS[kind];
  const primary = ids
    .map((id) => visible.find((t) => t.id === id))
    .filter((t): t is EntityTab => t !== undefined);
  const more = visible.filter((t) => !ids.includes(t.id));
  return { primary, more };
}
