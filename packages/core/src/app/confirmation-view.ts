// A stored confirmation as the view the wire and the answer view carry (spec 040).
import type { ConfirmationEntry, ConfirmationView, DiffPayload } from "@infra-plane/contracts";
import type { ConfirmationRecord } from "../domain/answer.js";
import type { RecordPreview } from "./operations/types.js";

/** Lifetime of a pending confirmation (spec 040 decision 7). */
export const CONFIRMATION_TTL_MS = 15 * 60_000;

export const confirmationView = (c: ConfirmationRecord): ConfirmationView => ({
  id: c.id,
  operation: c.operation,
  summary: c.summary,
  records: c.records,
  reasonRequired: c.reasonRequired,
  state: c.state,
  expiresAt: c.expiresAt,
  reason: c.reason,
  canUndo: c.state === "confirmed" && c.undo !== undefined,
  settledAt: c.settledAt,
  ...(c.message === undefined ? {} : { message: c.message }),
  ...(c.mark === undefined ? {} : { mark: c.mark }),
  ...(c.link === undefined ? {} : { link: c.link }),
  ...(c.undoUntil === undefined ? {} : { undoUntil: c.undoUntil }),
  ...(c.entry === undefined ? {} : { entry: c.entry }),
  ...(c.diff === undefined ? {} : { diff: c.diff }),
  ...(c.note === undefined ? {} : { note: c.note }),
});

/** The fields of a preview that ride on the stored confirmation (spec 072): entry, diff, note. */
export const confirmationExtras = (
  preview: RecordPreview,
): {
  entry?: ConfirmationEntry;
  diff?: DiffPayload;
  note?: string;
} => {
  const e = preview.entry;
  return {
    ...(e === undefined
      ? {}
      : {
          entry: {
            type: e.type,
            title: e.title,
            body: e.body,
            tags: [...e.tags],
            sources: e.sources.map((s) =>
              s.title === undefined ? { ref: s.ref } : { ...s, title: s.title },
            ),
            ...(e.context === undefined ? {} : { context: e.context }),
            ...(e.options === undefined ? {} : { options: [...e.options] }),
            ...(e.choice === undefined ? {} : { choice: e.choice }),
            ...(e.reasons === undefined ? {} : { reasons: [...e.reasons] }),
          },
        }),
    ...(preview.diff === undefined ? {} : { diff: preview.diff }),
    ...(preview.note === undefined ? {} : { note: preview.note }),
  };
};
