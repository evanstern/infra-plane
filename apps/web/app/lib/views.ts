// The view registry for the assistant panel (spec 033 D2, D4, SPEC 11.3, 11.4).
//
// A route describes the view it shows in one place: `export const handle = { view: ... }`. The
// panel reads the deepest match that has one. A page with no handle is named after its section
// (lib/sections.ts). The `key` identifies a view for the "Now looking at" rule: a page change adds
// a card only when the key changes.
//
// The interim suggested prompts below stand in until assist profiles exist: TASK-94 replaces
// `suggestionsFor` with the profile's own prompts and the tool list.
import { SECTIONS, type SectionId, sectionFor } from "./sections";

export type ViewKind =
  | "inbox"
  | "inbox-item"
  | "estate"
  | "node"
  | "vm"
  | "vm-tab"
  | "stack"
  | "stack-tab"
  | "service"
  | "service-tab"
  | "share"
  | "share-tab"
  | "engines"
  | "engine"
  | "devices"
  | "device"
  | "storage"
  | "expiry"
  | "backups"
  | "backup-subject"
  | "health"
  | "drift"
  | "secrets"
  | "plans"
  | "plan"
  | "timeline"
  | "schedules"
  | "audit"
  | "settings"
  | "other";

/** Names an icon; the panel maps it to a glyph. Kept as a string so this module has no UI imports. */
export type ViewIcon =
  | "estate"
  | "node"
  | "vm"
  | "backups"
  | "plans"
  | "audit"
  | "settings"
  | "view";

export interface ViewInfo {
  key: string;
  name: string;
  icon: ViewIcon;
  kind: ViewKind;
  /** The entity's name for prompts ("demo-web"), or null when the view has none. */
  subject?: string | null;
  /** The VM tab id, on `vm-tab` views. */
  tab?: string;
}

export interface ViewContext {
  params: Readonly<Record<string, string | undefined>>;
  /** Loader data of the matches above this one, deepest first. */
  ancestors: readonly unknown[];
}

/** What a route's `handle.view` is. Loader data may be undefined, signed-out or partial. */
export type ViewHandle = (data: unknown, ctx: ViewContext) => ViewInfo | null;

/** The part of a React Router match this module reads. */
export interface ViewMatch {
  pathname: string;
  params: Readonly<Record<string, string | undefined>>;
  data: unknown;
  handle?: unknown;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function nameOf(value: unknown): string | null {
  const name = record(value)?.name;
  return typeof name === "string" && name !== "" ? name : null;
}

function vmNameFrom(sources: readonly unknown[]): string | null {
  for (const s of sources) {
    const name = nameOf(record(s)?.vm);
    if (name) return name;
  }
  return null;
}

export const inboxView: ViewHandle = () => {
  return { key: "inbox", name: "Inbox", icon: "view", kind: "inbox" };
};

/** "Inbox · <item title>". The title comes from the item route's loader; without it the list's view stands. */
export const inboxItemView: ViewHandle = (data, { params }) => {
  const title = record(record(data)?.item)?.title;
  if (typeof title !== "string" || title === "") return null;
  return {
    key: `inbox:${params.item ?? ""}`,
    name: `Inbox · ${title}`,
    icon: "view",
    kind: "inbox-item",
    subject: title,
  };
};

export const estateView: ViewHandle = () => {
  return { key: "estate", name: "Estate", icon: "estate", kind: "estate" };
};

export const nodeView: ViewHandle = (data, { params }) => {
  const node = params.node ?? "";
  const name = nameOf(record(data)?.node) ?? node;
  return { key: `node:${node}`, name, icon: "node", kind: "node", subject: name };
};

export const vmView: ViewHandle = (data, { params }) => {
  const vmid = params.vmid ?? "";
  const name = nameOf(record(data)?.vm) ?? `VM ${vmid}`;
  return { key: `vm:${vmid}`, name, icon: "vm", kind: "vm", subject: name };
};

export const stackView: ViewHandle = (data, { params }) => {
  const key = params.stack ?? "";
  const name = nameOf(record(data)?.detail) ?? key.slice(key.indexOf("/") + 1);
  return { key: `stack:${key}`, name, icon: "view", kind: "stack", subject: name };
};

export const serviceView: ViewHandle = (data, { params }) => {
  const name = params.service ?? "";
  const shown = nameOf(record(data)?.entry) ?? name;
  return { key: `service:${name}`, name: shown, icon: "view", kind: "service", subject: shown };
};

/** A share's name from its page's key params (`<instance>/<share>`). */
const shareName = (params: Readonly<Record<string, string | undefined>>): string =>
  `${params.instance ?? ""}/${params.share ?? ""}`;

export const shareView: ViewHandle = (_data, { params }) => {
  const name = shareName(params);
  return { key: `share:${name}`, name, icon: "view", kind: "share", subject: name };
};

/** The view of one share tab, named "nas-a/media · Health tab". */
export function shareTabView(tab: string): ViewHandle {
  return (_data, { params }) => {
    const name = shareName(params);
    const label = TAB_LABELS[tab] ?? tab;
    return {
      key: `share:${name}:${tab}`,
      name: `${name} · ${label} tab`,
      icon: "view",
      kind: "share-tab",
      subject: name,
      tab,
    };
  };
}

export const sharesView: ViewHandle = () => ({
  key: "estate:shares",
  name: "Shares",
  icon: "view",
  kind: "storage",
});

export const shareInstanceView: ViewHandle = (_data, { params }) => {
  const name = params.instance ?? "";
  return {
    key: `shares:${name}`,
    name: `Shares of ${name}`,
    icon: "view",
    kind: "storage",
    subject: name,
  };
};

export const enginesView: ViewHandle = () => {
  return { key: "estate:engines", name: "Context engines", icon: "view", kind: "engines" };
};

export const engineView: ViewHandle = (data, { params }) => {
  const engine = params.engine ?? "";
  const name = nameOf(record(record(data)?.detail)?.engine) ?? engine;
  return { key: `engine:${engine}`, name, icon: "view", kind: "engine", subject: name };
};

export const devicesView: ViewHandle = () => {
  return { key: "estate:devices", name: "Discovered devices", icon: "view", kind: "devices" };
};

export const deviceView: ViewHandle = (data, { params }) => {
  const key = params.key ?? "";
  const device = record(data)?.device;
  const host = record(device)?.hostname;
  const name = nameOf(device) ?? (typeof host === "string" && host !== "" ? host : key);
  return { key: `device:${key}`, name, icon: "view", kind: "device", subject: name };
};

export const storageReportView: ViewHandle = () => {
  return { key: "estate:storage", name: "Storage", icon: "view", kind: "storage" };
};

export const expiryReportView: ViewHandle = () => {
  return { key: "estate:expiry", name: "Expiry", icon: "view", kind: "expiry" };
};

const TAB_LABELS: Record<string, string> = {
  dependencies: "Dependencies",
  docs: "Docs",
  backups: "Backups",
  snapshots: "Snapshots",
  resources: "Resources",
  console: "Console",
  changes: "Changes",
  logs: "Logs",
  health: "Health",
  secrets: "Secrets",
  routes: "Routes",
  "dns-records": "DNS records",
  overview: "Overview",
};

/** The view of one VM tab, named "demo-web · Backups tab". The VM's name comes from a parent. */
export function vmTabView(tab: string): ViewHandle {
  return (data, { params, ancestors }) => {
    const vmid = params.vmid ?? "";
    const vm = vmNameFrom([data, ...ancestors]) ?? `VM ${vmid}`;
    const label = TAB_LABELS[tab] ?? tab;
    return {
      key: `vm:${vmid}:${tab}`,
      name: `${vm} · ${label} tab`,
      icon: "vm",
      kind: "vm-tab",
      subject: vm,
      tab,
    };
  };
}

/** The view of one stack tab, named "demo-shop · Logs tab". The name comes from the layout's detail. */
export function stackTabView(tab: string): ViewHandle {
  return (data, { params, ancestors }) => {
    const key = params.stack ?? "";
    let stack = key.slice(key.indexOf("/") + 1);
    for (const s of [data, ...ancestors]) {
      const name = nameOf(record(s)?.detail);
      if (name) {
        stack = name;
        break;
      }
    }
    const label = TAB_LABELS[tab] ?? tab;
    return {
      key: `stack:${key}:${tab}`,
      name: `${stack} · ${label} tab`,
      icon: "view",
      kind: "stack-tab",
      subject: stack,
      tab,
    };
  };
}

/** The view of one service tab, named "shop · Docs tab". The name comes from the layout's entry. */
export function serviceTabView(tab: string): ViewHandle {
  return (data, { params, ancestors }) => {
    const key = params.service ?? "";
    let service = key;
    for (const s of [data, ...ancestors]) {
      const name = nameOf(record(s)?.entry);
      if (name) {
        service = name;
        break;
      }
    }
    const label = TAB_LABELS[tab] ?? tab;
    return {
      key: `service:${key}:${tab}`,
      name: `${service} · ${label} tab`,
      icon: "view",
      kind: "service-tab",
      subject: service,
      tab,
    };
  };
}

export const backupsReportView: ViewHandle = () => {
  return { key: "estate:backups", name: "Backups", icon: "backups", kind: "backups" };
};

export const dependencyMapView: ViewHandle = () => {
  return { key: "estate:map", name: "Dependency map", icon: "estate", kind: "estate" };
};

export const healthReportView: ViewHandle = () => {
  return { key: "estate:health", name: "Health", icon: "view", kind: "health" };
};

export const logsReportView: ViewHandle = () => {
  return { key: "estate:logs", name: "Logs", icon: "view", kind: "other" };
};

export const driftReportView: ViewHandle = () => {
  return { key: "estate:drift", name: "Drift", icon: "view", kind: "drift" };
};

export const hygieneReportView: ViewHandle = () => {
  return { key: "estate:hygiene", name: "Hygiene", icon: "view", kind: "other" };
};

export const secretsView: ViewHandle = () => {
  return { key: "secrets", name: "Secrets", icon: "view", kind: "secrets" };
};

export const provisionView: ViewHandle = () => {
  return { key: "provision", name: "New VM", icon: "view", kind: "other" };
};

export const vmProposalView: ViewHandle = (_data, { params }) => {
  return {
    key: `vm-proposal:${params.id ?? ""}`,
    name: "VM proposal",
    icon: "view",
    kind: "other",
  };
};

export const updatesView: ViewHandle = () => {
  return { key: "updates", name: "Updates", icon: "view", kind: "other" };
};

export const backupSubjectView: ViewHandle = (_data, { params }) => {
  const key = params.key ?? "";
  return {
    key: `estate:backups:${key}`,
    name: `Backups · ${key}`,
    icon: "backups",
    kind: "backup-subject",
    subject: key,
  };
};

export const plansView: ViewHandle = () => {
  return { key: "plans", name: "Plans", icon: "plans", kind: "plans" };
};

export const planView: ViewHandle = (_data, { params }) => {
  const id = params.id ?? "";
  return { key: `plan:${id}`, name: `Plan ${id}`, icon: "plans", kind: "plan", subject: id };
};

/** "Incident · <title>". The title comes from the page's loader. */
export const incidentView: ViewHandle = (data, { params }) => {
  const id = params.id ?? "";
  const title = record(record(data)?.incident)?.title;
  const name = typeof title === "string" && title !== "" ? title : "Incident";
  return {
    key: `incident:${id}`,
    name: `Incident · ${name}`,
    icon: "view",
    kind: "other",
    subject: name,
  };
};

/** "Runbook · <title>". The title comes from the page's loader. */
export const runbookView: ViewHandle = (data, { params }) => {
  const id = params.id ?? "";
  const title = record(record(data)?.runbook)?.title;
  const name = typeof title === "string" && title !== "" ? title : "Runbook";
  return {
    key: `runbook:${id}`,
    name: `Runbook · ${name}`,
    icon: "view",
    kind: "other",
    subject: name,
  };
};

export const timelineView: ViewHandle = () => {
  return { key: "timeline", name: "Timeline", icon: "view", kind: "timeline" };
};

/** The Automation page: its Runs list and Schedules section (spec 047 D10, spec 052). The view kind stays "schedules", the one that carries the page's assistant context. */
export const agentsView: ViewHandle = () => {
  return {
    key: "agents:schedules",
    name: "Automation · Schedules",
    icon: "view",
    kind: "schedules",
  };
};

export const auditView: ViewHandle = () => {
  return { key: "audit", name: "Audit log", icon: "audit", kind: "audit" };
};

export const settingsView: ViewHandle = () => {
  return { key: "settings", name: "Settings", icon: "settings", kind: "settings" };
};

const SECTION_KINDS: Partial<Record<SectionId, ViewKind>> = {
  inbox: "inbox",
  estate: "estate",
  plans: "plans",
};
const SECTION_ICONS: Partial<Record<SectionId, ViewIcon>> = { estate: "estate", plans: "plans" };

function sectionView(pathname: string): ViewInfo {
  const id = sectionFor(pathname);
  const section = SECTIONS.find((s) => s.id === id);
  if (!id || !section) return { key: "page", name: "This page", icon: "view", kind: "other" };
  return {
    key: `section:${id}`,
    name: section.label,
    icon: SECTION_ICONS[id] ?? "view",
    kind: SECTION_KINDS[id] ?? "other",
  };
}

/**
 * The view the panel is looking at: the deepest match whose `handle.view` returns one, else the
 * section's name. A handle never throws into the shell: a failure falls through to the next match.
 */
export function viewFromMatches(matches: readonly ViewMatch[], pathname: string): ViewInfo {
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i];
    const fn = record(m?.handle)?.view;
    if (!m || typeof fn !== "function") continue;
    const ancestors = matches
      .slice(0, i)
      .reverse()
      .map((a) => a.data);
    try {
      const view = (fn as ViewHandle)(m.data, { params: m.params, ancestors });
      if (view) return view;
    } catch {
      // Fall through to the next match, then the section.
    }
  }
  return sectionView(pathname);
}

/**
 * Interim suggested prompts, two or three per view kind, filled with the entity's name (D4).
 * TASK-94 replaces this with the assist profile's prompts.
 */
export function suggestionsFor(view: ViewInfo): string[] {
  const s = view.subject || view.name;
  switch (view.kind) {
    case "inbox":
      return ["What needs me most today?", "Why are items ranked this way?"];
    case "inbox-item":
      return ["Why is this item here?", "What would clear this item?"];
    case "estate":
      return [
        "Which nodes are in the estate?",
        "What do the docs say about backups?",
        "Which VMs have no recent backup?",
      ];
    case "node":
      return [`What do the docs say about ${s}?`, `Which VMs run on ${s}?`];
    case "vm":
      return [
        `What do the docs say about ${s}?`,
        `When was ${s} last backed up?`,
        `What is ${s} used for?`,
      ];
    case "vm-tab":
      if (view.tab === "snapshots") {
        return [`What snapshots does ${s} have?`, `How do I roll ${s} back to a snapshot?`];
      }
      if (view.tab === "changes") {
        return [`What changed on ${s} recently?`, `Who last changed ${s}?`];
      }
      return [`When was ${s} last backed up?`, `How are backups of ${s} set up?`];
    case "stack":
      return [
        `Which workloads does ${s} run?`,
        `Is anything in ${s} stopped or unhealthy?`,
        `What do the docs say about ${s}?`,
      ];
    case "stack-tab":
      if (view.tab === "logs") {
        return [`What do the latest ${s} logs show?`, `Are there errors in the ${s} logs?`];
      }
      if (view.tab === "changes") {
        return [`What changed in ${s} recently?`, `Who last restarted or stopped ${s}?`];
      }
      return [`Which workloads does ${s} run?`, `Is anything in ${s} stopped or unhealthy?`];
    case "service":
      return [
        `What is ${s} for?`,
        `Is ${s} backed up and restore-tested?`,
        `What do the docs say about ${s}?`,
      ];
    case "service-tab":
      if (view.tab === "changes") {
        return [`What changed in ${s} recently?`, `Who last changed ${s}?`];
      }
      if (view.tab === "backups") {
        return [`When was ${s} last backed up?`, `Has a restore of ${s} been tested?`];
      }
      if (view.tab === "logs") {
        return [`What do the latest ${s} logs show?`, `Are there errors in the ${s} logs?`];
      }
      return [`What is ${s} for?`, `What do the docs say about ${s}?`];
    case "share":
      return [
        `When will ${s} fill?`,
        `Which hosts mount ${s}, and are the mounts healthy?`,
        `What do the docs say about ${s}?`,
      ];
    case "share-tab":
      if (view.tab === "health") {
        return [`Are the mounts of ${s} healthy?`, `Which checks cover ${s}?`];
      }
      if (view.tab === "changes") {
        return [`What changed on ${s} recently?`, `When was ${s} last remounted?`];
      }
      return [`When will ${s} fill?`, `Which hosts mount ${s}?`];
    case "engines":
      return ["Which engine answered most questions last week?", "Is any engine slow?"];
    case "engine":
      return [`Why might ${s} be slow?`, `What does ${s} report about itself?`];
    case "devices":
      return [
        "Which devices has discovery found that nobody has adopted?",
        "Which devices were ignored?",
      ];
    case "device":
      return [`What is ${s}?`, "Which devices has discovery found that nobody has adopted?"];
    case "storage":
      return ["Which storage will fill soonest?", "Are any mounts stale?"];
    case "expiry":
      return ["What expires next?", "Which tunnels are down?"];
    case "backups":
      return ["Which backups failed recently?", "How are backups scheduled?"];
    case "backup-subject":
      return [`When was ${s} last backed up?`, `How are backups of ${s} set up?`];
    case "plans":
      return ["What does a plan do?", "Which plans are waiting for approval?"];
    case "plan":
      return ["What would this plan change?", "Why does this plan need approval?"];
    case "timeline":
      return ["What changed in the last 24 hours?", "Which changes were made recently?"];
    case "schedules":
      return ["Which schedules failed recently?", "When does each schedule run next?"];
    case "audit":
      return ["What does the audit log record?", "How is the audit log kept intact?"];
    case "settings":
      return ["What can I change in Settings?", "What do the docs say about the assistant?"];
    default:
      return ["What can you answer here?", "What do the docs cover?"];
  }
}
