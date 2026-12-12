// Where the command bar's Go to results come from (spec 035 D1). Pure: builds `GoTarget`s from data
// the shell already loads. Entities from the estate tree, pages from the section and user-menu
// registries, reports from `REPORTS`, conversations from the built conversations list.
import type { ConversationSummary } from "@infra-plane/contracts";
import type { GoTarget } from "~/lib/command-search";
import { ENTITY_TABS } from "~/lib/entity-tabs";
import { availableSections } from "~/lib/sections";
import type { TreeNode } from "~/lib/tree";
import { userMenuEntries } from "~/lib/user-menu";

export interface Report {
  id: string;
  name: string;
  to: string;
  /** True once the report's route exists in `routes.ts`, like the top bar's links (spec 032 D1). */
  available: boolean;
}

/** The built reports, under the Reports heading. A card adds one by adding a row. */
export const REPORTS: readonly Report[] = [
  { id: "backups", name: "Backups", to: "/estate/reports/backups", available: true },
  { id: "drift", name: "Drift", to: "/estate/reports/drift", available: true },
  { id: "hygiene", name: "Hygiene", to: "/estate/reports/hygiene", available: true },
  { id: "expiry", name: "Expiry", to: "/estate/reports/expiry", available: true },
];

export function reportTargets(): GoTarget[] {
  return REPORTS.filter((r) => r.available).map((r) => ({
    id: `report:${r.id}`,
    group: "reports",
    kind: "Report",
    name: r.name,
    to: r.to,
  }));
}

/** The top bar's sections, the user menu's pages, Ask and All conversations. */
export function pageTargets(): GoTarget[] {
  const pages: { id: string; name: string; to: string }[] = [
    ...availableSections().map((s) => ({ id: s.id, name: s.label, to: s.to })),
    ...userMenuEntries().map((e) => ({ id: e.id, name: e.label, to: e.to })),
    { id: "ask", name: "Ask", to: "/ask" },
    { id: "conversations", name: "All conversations", to: "/conversations" },
  ];
  return pages.map((p) => ({
    id: `page:${p.id}`,
    group: "pages",
    kind: "Page",
    name: p.name,
    to: p.to,
  }));
}

export function conversationTargets(items: readonly ConversationSummary[]): GoTarget[] {
  return [...items]
    .sort((a, b) => Date.parse(b.lastTurnAt) - Date.parse(a.lastTurnAt))
    .map((c) => ({
      id: `conversation:${c.conversationId}`,
      group: "conversations",
      kind: "Conversation",
      name: c.firstQuestion,
      to: `/ask/${encodeURIComponent(c.conversationId)}`,
    }));
}

/** The scope entity: what the page the bar was opened on is about. */
export interface ScopeTabs {
  /** The scope entity's address, so its tabs and its tree row are told apart. */
  to: string;
  name: string;
  /** Tab ids the entity's page shows. */
  shown: readonly string[];
}

/**
 * Nodes and VMs from the tree, each with its address; then VM tabs (all of them for other VMs,
 * matched only when the query names the tab; those the page shows for the scope VM, ranked first).
 */
export function entityTargets(tree: TreeNode | null, scope: ScopeTabs | null): GoTarget[] {
  if (!tree) return [];
  const out: GoTarget[] = [];
  const tabs: GoTarget[] = [];
  for (const node of tree.children) {
    out.push({
      id: node.id,
      group: "entities",
      kind: "Node",
      name: node.name,
      detail: node.to,
      to: node.to,
    });
    for (const vm of node.children) {
      out.push({
        id: vm.id,
        group: "entities",
        kind: "VM",
        name: vm.name,
        detail: vm.to,
        to: vm.to,
      });
      const inScope = scope?.to === vm.to;
      for (const tab of ENTITY_TABS.vm) {
        if (tab.path === "") continue;
        if (inScope && !scope?.shown.includes(tab.id)) continue;
        tabs.push({
          id: `${vm.id}:${tab.id}`,
          group: "entities",
          kind: "VM tab",
          name: `${vm.name} ${tab.label}`,
          detail: `${vm.to}/${tab.path}`,
          to: `${vm.to}/${tab.path}`,
          ...(inScope ? { inScope: true } : { tabLabel: tab.label }),
        });
      }
    }
  }
  return [...out, ...tabs];
}
