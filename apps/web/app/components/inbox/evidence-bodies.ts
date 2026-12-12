// The registry of evidence bodies (spec 034 D1): an optional body per item kind, shown under the
// evidence rows (a chart, a diff, grouped events). A kind without one shows rows only. A feature
// slice registers its body with one call; neither the Inbox page nor the evidence view changes.
import type { ComponentType } from "react";
import { ScheduleFailedBody } from "~/components/schedules/failed-run-body";
import type { InboxItem } from "~/lib/api";
import { CheckHistoryBody } from "./check-history-body";
import { StorageWillFillBody } from "./storage-will-fill-body";

export type EvidenceBody = ComponentType<{ item: InboxItem }>;

const bodies = new Map<string, EvidenceBody>();

/** Registers the body for a kind id. Passing null removes it. */
export function registerEvidenceBody(kind: string, body: EvidenceBody | null): void {
  if (body === null) bodies.delete(kind);
  else bodies.set(kind, body);
}

export function evidenceBodyFor(kind: string): EvidenceBody | null {
  return bodies.get(kind) ?? null;
}

// Kinds that ship their own body register it here, at module load (spec 047 D8).
registerEvidenceBody("schedule.failed", ScheduleFailedBody);
// The check kinds of spec 045 show the check's recent results.
registerEvidenceBody("check.down", CheckHistoryBody);
registerEvidenceBody("check.silent", CheckHistoryBody);
// Storage that will fill shows its capacity chart with the forecast (spec 060).
registerEvidenceBody("storage.will-fill", StorageWillFillBody);
