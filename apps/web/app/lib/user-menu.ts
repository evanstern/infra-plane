// The user menu's links (spec 032 D8, SPEC 5.4), in the product's order. A link whose page is not
// built is left out, not shown disabled; a later card flips `available`. Sign out is not here: it
// is a form post, rendered by the menu itself.

export interface UserMenuEntry {
  id: "audit" | "policy" | "secrets" | "agent-keys" | "household-status" | "settings";
  label: string;
  to: string;
  available: boolean;
}

export const USER_MENU_ENTRIES: readonly UserMenuEntry[] = [
  { id: "audit", label: "Audit", to: "/audit", available: true },
  { id: "policy", label: "Policy", to: "/policy", available: false }, // TASK-71
  { id: "secrets", label: "Secrets", to: "/secrets", available: true },
  { id: "agent-keys", label: "Agent keys", to: "/agent-keys", available: true },
  // The page household members see (spec 133); an operator can look at it as they do.
  { id: "household-status", label: "Household status", to: "/status", available: true },
  { id: "settings", label: "Settings", to: "/settings", available: true },
];

export function userMenuEntries(): UserMenuEntry[] {
  return USER_MENU_ENTRIES.filter((e) => e.available);
}
