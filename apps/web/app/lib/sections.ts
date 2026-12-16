// The top bar's section links (spec 032 D1, SPEC 5.3). One list, fixed order.
//
// A link shows once its page exists. A later card turns its link on by flipping `available` to
// true here; nothing in the shell changes.

export type SectionId = "inbox" | "estate" | "plans" | "timeline" | "agents";

export interface Section {
  id: SectionId;
  label: string;
  to: string;
  /** What the section holds, as a tooltip and the accessible description. */
  description?: string;
  /** True once the section's route exists in `routes.ts`. */
  available: boolean;
}

export const SECTIONS: readonly Section[] = [
  { id: "inbox", label: "Inbox", to: "/inbox", available: true },
  { id: "estate", label: "Estate", to: "/estate", available: true },
  { id: "plans", label: "Plans", to: "/plans", available: true },
  { id: "timeline", label: "Timeline", to: "/timeline", available: true },
  {
    id: "agents",
    label: "Automation",
    to: "/agents",
    description: "Runs, schedules, runbooks and reports",
    available: true,
  }, // TASK-54
];

export function availableSections(): Section[] {
  return SECTIONS.filter((s) => s.available);
}

/** Where `/` goes: the first available section (D2). The Inbox takes over by turning on. */
export function landingPath(): string {
  return availableSections()[0]?.to ?? "/estate";
}

/** The section a path belongs to, or null for pages that are not top bar links. */
export function sectionFor(pathname: string): SectionId | null {
  for (const s of SECTIONS) {
    if (pathname === s.to || pathname.startsWith(`${s.to}/`)) return s.id;
  }
  // The Timeline also owns incident pages (SPEC 5.7).
  if (pathname === "/incidents" || pathname.startsWith("/incidents/")) return "timeline";
  return null;
}
