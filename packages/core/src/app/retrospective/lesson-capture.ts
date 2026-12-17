// Opening the lesson capture review from a retrospective proposal (spec 182 D4, ADR-0051).
// Accepting a `lesson-draft` never writes the lesson: it puts the draft on a stub conversation's
// answer as the usual pending confirmation (see capture-stub.ts). The operator edits and confirms
// it there; only that confirmation writes the lesson, and Undo works as for any lesson.

import type { Actor } from "../../domain/audit.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { QaCapture } from "../qa-capture.js";
import { openStubReview } from "./capture-stub.js";

export interface LessonDraftInput {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  /** Audit seqs the lesson rests on; they become the lesson's sources. */
  readonly citations: readonly number[];
}

export interface RetroLessonCapture {
  /** True when lessons can be captured here (a writable knowledge store is configured). */
  available(): boolean;
  /** Opens the review prefilled; returns the conversation to open (`/ask/<id>`). */
  open(
    actor: Actor,
    draft: LessonDraftInput,
  ): Promise<{ readonly conversationId: string; readonly answerId: string }>;
}

export const LESSON_STUB_QUESTION = "Lesson proposed by the weekly retrospective";

export const createLessonCapture = (opts: {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly capture: () => Pick<QaCapture, "submit">;
  readonly available: () => boolean;
}): RetroLessonCapture => ({
  available: opts.available,

  open: (actor, draft) =>
    openStubReview(opts, actor, LESSON_STUB_QUESTION, {
      kind: "lesson",
      title: draft.title,
      body: draft.body,
      tags: [...draft.tags],
      sources: draft.citations.map((seq) => ({ ref: `audit:${seq}`, title: `Audit row ${seq}` })),
    }),
});
