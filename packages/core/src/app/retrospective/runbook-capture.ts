// Opening the Runbook change capture review from a retrospective proposal (spec 183 D5, ADR-0051).
// Accepting a `runbook-draft` never opens a pull request. It puts the draft on a stub
// conversation's answer as the usual pending confirmation (see capture-stub.ts); the operator's
// confirmation there is what opens the draft pull request through the existing forge flow.

import type { Actor } from "../../domain/audit.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { QaCapture } from "../qa-capture.js";
import { openStubReview } from "./capture-stub.js";

export interface RunbookDraftInput {
  readonly path: string;
  readonly title: string;
  readonly markdown: string;
  /** Audit seqs the draft rests on; the pull request description cites them. */
  readonly citations: readonly number[];
}

export interface RetroRunbookCapture {
  /** True when a runbook change can be captured here (a forge repository is configured). */
  available(): boolean;
  /** Opens the review prefilled; returns the conversation to open (`/ask/<id>`). */
  open(
    actor: Actor,
    draft: RunbookDraftInput,
  ): Promise<{ readonly conversationId: string; readonly answerId: string }>;
}

export const RUNBOOK_STUB_QUESTION = "Runbook proposed by the weekly retrospective";

/** The pull request description: what it is and the audit rows it rests on. */
export const runbookPrBody = (d: RunbookDraftInput): string =>
  [
    "A draft runbook proposed by the weekly retrospective from a sequence of operations an operator ran by hand in several sessions. Fill in the purpose line and check every step and parameter before merging.",
    "",
    "Audit rows:",
    ...d.citations.map((seq) => `- audit:${seq}`),
  ].join("\n");

export const createRunbookCapture = (opts: {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly capture: () => Pick<QaCapture, "submit">;
  /** The repositories a runbook change may target; the first is prefilled. */
  readonly repos: () => readonly string[];
  /** The file as it stands on `main`; null when it does not exist. */
  readonly current?: (repo: string, path: string) => Promise<string | null>;
}): RetroRunbookCapture => ({
  available: () => opts.repos().length > 0,

  async open(actor, draft) {
    const repo = opts.repos()[0];
    if (repo === undefined) throw new Error("no repository is configured for runbook changes");
    const current = opts.current ? await opts.current(repo, draft.path) : null;
    return openStubReview(opts, actor, RUNBOOK_STUB_QUESTION, {
      kind: "runbook",
      repo,
      base: "main",
      path: draft.path,
      title: draft.title,
      body: runbookPrBody(draft),
      content: draft.markdown,
      current,
    });
  },
});
