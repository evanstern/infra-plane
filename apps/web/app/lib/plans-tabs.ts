// Spec 144: the plans list is tabs by state. Each tab holds some plan statuses; an old `?status=`
// value (a plan status) selects the tab that holds it.
export const PLAN_TABS = [
  { id: "needs", label: "Needs you", statuses: ["pending", "approved"] },
  { id: "running", label: "Running", statuses: ["applying"] },
  { id: "finished", label: "Finished", statuses: ["applied"] },
  { id: "notrun", label: "Not run", statuses: ["rejected", "expired", "invalid"] },
  { id: "all", label: "All", statuses: [] as string[] },
] as const;

export type PlanTabId = (typeof PLAN_TABS)[number]["id"];

/** The tab a `?status=` value selects: a tab id, or a plan status held by a tab. Else null. */
export function tabForStatus(value: string): PlanTabId | null {
  const byId = PLAN_TABS.find((t) => t.id === value);
  if (byId) return byId.id;
  const byStatus = PLAN_TABS.find((t) => (t.statuses as readonly string[]).includes(value));
  return byStatus ? byStatus.id : null;
}

/** Whether a plan of this status belongs on the tab. */
export function tabHolds(tab: PlanTabId, status: string): boolean {
  const t = PLAN_TABS.find((x) => x.id === tab);
  return !!t && (t.id === "all" || (t.statuses as readonly string[]).includes(status));
}
