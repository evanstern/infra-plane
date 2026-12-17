// Folds a plan's events into one timeline entry (spec 145). Pure: the service reads the plan's
// events through a source, this decides which event carries the entry and what it says.
import {
  TIMELINE_SUMMARY_MAX,
  type TimelineEventView,
  type TimelineKind,
  type TimelineOutcome,
} from "@infra-plane/contracts";
import { compareNewestFirst, type TimelineEvent } from "../domain/timeline.js";

/** Every recorded event of one plan, as its source read them (unfiltered). */
export interface PlanGroup {
  /** The plan's brief title, else the action in words. */
  readonly title: string;
  /** The plan's events, any order. */
  readonly events: readonly TimelineEvent[];
}

/** Kinds whose event ends a plan's life by running it. */
const APPLIED_KINDS: ReadonlySet<TimelineKind> = new Set([
  "change.applied",
  "storage.remount",
  "cert.renewed",
]);

const oneLine = (s: string): string =>
  s.length <= TIMELINE_SUMMARY_MAX ? s : `${s.slice(0, TIMELINE_SUMMARY_MAX - 1)}…`;

/** Where the plan ended, in words, from its newest event. */
export const planEndWords = (last: Pick<TimelineEvent, "kind" | "outcome">): string => {
  if (APPLIED_KINDS.has(last.kind)) {
    if (last.outcome === "failed") return "applied, failed";
    if (last.outcome === "unknown") return "applied, outcome unknown";
    return "applied, succeeded";
  }
  if (last.kind === "plan.approved") return "approved, not run";
  if (last.kind === "plan.rejected") return "rejected";
  return "waiting for approval";
};

/** The plan's events in the order they happened: oldest first. */
export const oldestFirst = (events: readonly TimelineEvent[]): TimelineEvent[] =>
  [...events].sort((a, b) => compareNewestFirst(b, a));

/** The entry for a plan, placed on `at` (its newest matching event): where it ended, in words. */
export const foldPlan = (
  planId: string,
  group: PlanGroup,
  at: TimelineEvent,
): TimelineEvent & { plan: NonNullable<TimelineEventView["plan"]> } => {
  const events = oldestFirst(group.events);
  const last = events[events.length - 1] ?? at;
  const outcome: TimelineOutcome | null = APPLIED_KINDS.has(last.kind) ? last.outcome : null;
  return {
    ...at,
    summary: oneLine(`${group.title} — ${planEndWords(last)}`),
    outcome,
    link: `/plans/${encodeURIComponent(planId)}`,
    plan: {
      id: planId,
      title: group.title,
      events: events.map((e) => ({ ...e })),
    },
  };
};
