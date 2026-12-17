// Settings in five tabs (spec 163 D1, D6): the one registry of which section sits in which tab,
// and the rules that turn an address (?tab=, ?open=, #section) into a tab and an open section.

export type SettingsTabId = "general" | "access" | "sources" | "assistant" | "alerts";

export type SettingsSectionId =
  | "appearance"
  | "realm"
  | "people"
  | "host-access"
  | "credentials"
  | "agent-keys"
  | "agent-runtimes"
  | "sandbox"
  | "source-of-truth"
  | "skipped-disks"
  | "wikis"
  | "context-engines"
  | "adapter-plugins"
  | "mcp-servers"
  | "logs"
  | "storage"
  | "models"
  | "answer-quality"
  | "retrospective"
  | "memory"
  | "notifications"
  | "expiry-windows"
  | "audit-export";

export type SettingsTab = {
  id: SettingsTabId;
  label: string;
  sections: readonly { id: SettingsSectionId; label: string }[];
};

export const SETTINGS_TABS: readonly SettingsTab[] = [
  {
    id: "general",
    label: "General",
    sections: [
      { id: "appearance", label: "Appearance" },
      { id: "realm", label: "Realm" },
    ],
  },
  {
    id: "access",
    label: "Access",
    sections: [
      { id: "people", label: "People" },
      { id: "host-access", label: "Host access" },
      { id: "credentials", label: "Credentials" },
      { id: "agent-keys", label: "Agent keys" },
      { id: "agent-runtimes", label: "Agent runtimes" },
      { id: "sandbox", label: "Sandbox" },
    ],
  },
  {
    id: "sources",
    label: "Sources",
    sections: [
      { id: "source-of-truth", label: "Source of truth" },
      { id: "skipped-disks", label: "Skipped disks" },
      { id: "wikis", label: "Wikis" },
      { id: "context-engines", label: "Context engines" },
      { id: "adapter-plugins", label: "Adapter plugins" },
      { id: "mcp-servers", label: "MCP servers" },
      { id: "logs", label: "Logs" },
      { id: "storage", label: "Storage" },
    ],
  },
  {
    id: "assistant",
    label: "Assistant",
    sections: [
      { id: "models", label: "Models" },
      { id: "answer-quality", label: "Answer quality" },
      { id: "retrospective", label: "Weekly retrospective" },
      { id: "memory", label: "Memory" },
    ],
  },
  {
    id: "alerts",
    label: "Alerts and audit",
    sections: [
      { id: "notifications", label: "Notifications" },
      { id: "expiry-windows", label: "Expiry windows" },
      { id: "audit-export", label: "Audit export" },
    ],
  },
];

/** Every section, in tab order. */
export const SETTINGS_SECTIONS: readonly {
  id: SettingsSectionId;
  label: string;
  tab: SettingsTabId;
}[] = SETTINGS_TABS.flatMap((t) => t.sections.map((s) => ({ ...s, tab: t.id })));

/** Anchors that older links and docs use, mapped to the section that now holds them. */
export const OLD_SETTINGS_ANCHORS: Readonly<Record<string, SettingsSectionId>> = {
  plugins: "adapter-plugins",
};

export function settingsTabOf(section: SettingsSectionId): SettingsTabId {
  const found = SETTINGS_SECTIONS.find((s) => s.id === section);
  return found ? found.tab : "general";
}

function sectionFromId(raw: string | null | undefined): SettingsSectionId | null {
  if (!raw) return null;
  const id = OLD_SETTINGS_ANCHORS[raw] ?? raw;
  return SETTINGS_SECTIONS.some((s) => s.id === id) ? (id as SettingsSectionId) : null;
}

function tabFromId(raw: string | null | undefined): SettingsTabId | null {
  return SETTINGS_TABS.find((t) => t.id === raw)?.id ?? null;
}

export type SettingsLocation = {
  tab: SettingsTabId;
  /** The section the address asks to open, if any. */
  open: SettingsSectionId | null;
  /** True when the address named a tab or a section (so the default does not apply). */
  explicit: boolean;
};

/**
 * Reads the address. `open` (then `#section`) selects the section's tab and opens it; `tab`
 * selects a tab; an unknown id is ignored. With nothing usable the page opens on the first tab
 * with a section in `attention`, else General (D6).
 */
export function resolveSettingsLocation(
  search: string,
  hash: string,
  attention: ReadonlySet<SettingsSectionId> | readonly SettingsSectionId[] = [],
): SettingsLocation {
  const params = new URLSearchParams(search);
  const open = sectionFromId(params.get("open")) ?? sectionFromId(hash.replace(/^#/, ""));
  if (open) return { tab: settingsTabOf(open), open, explicit: true };
  const tab = tabFromId(params.get("tab"));
  if (tab) return { tab, open: null, explicit: true };
  const needs = new Set(attention);
  const first = SETTINGS_TABS.find((t) => t.sections.some((s) => needs.has(s.id)));
  return { tab: first?.id ?? "general", open: null, explicit: false };
}

/**
 * The sentence under the title (D4). `sections` is every section with its state; `loading` is true
 * while any has not reported.
 */
export function settingsBrief(attention: readonly SettingsSectionId[], loading: boolean): string {
  if (loading) return "Checking the settings…";
  const names = SETTINGS_SECTIONS.filter((s) => attention.includes(s.id)).map((s) => s.label);
  if (names.length === 0) return "Everything is in order.";
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Everything is in order except ${list}.`;
}
