// The retrospective service (spec 177 D5, D6, D9): what the operator does with a run's proposals.
// Accepting is the operator's own act and only ever opens a research item, makes an eval draft or opens the lesson or runbook review or notes a policy hint;
// nothing is accepted automatically, and a tainted proposal is accepted only after the operator has
// opened its full preview. Every run, accept and dismiss is audited with the finding key and the
// audit rows it cites.

import { memoryReviewOf } from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { AuditService } from "../audit-service.js";
import type { EvalDraftService } from "../evals/draft.js";
import type { InboxService } from "../inbox/service.js";
import type { RetroLessonCapture } from "./lesson-capture.js";
import { type RetroMemoryDecider, syncMemoryStates } from "./memory-filing.js";
import type { RetroProposal, RetroRunRecord } from "./record.js";
import type { RetroRunbookCapture } from "./runbook-capture.js";
import { listRetroRuns, type RetroRunner, type RetroRunOutcome } from "./runner.js";

/** The audit arguments of a decision: the finding key, the miner and the audit rows it cites. */
export const decisionAuditArgs = (p: RetroProposal): Readonly<Record<string, unknown>> => ({
  findingKey: p.key,
  miner: p.minerId,
  evidenceSeqs: p.evidence.map((e) => e.seq),
  tainted: p.tainted,
  ...(p.resultId ? { resultId: p.resultId } : {}),
});

/** How to take back a decision on a memory note (spec 185 D3): the note's own Undo token. */
export interface RetroUndo {
  readonly token: string;
  readonly until: string;
}

export interface RetroDecision {
  readonly run: RetroRunRecord;
  readonly proposal: RetroProposal;
  /** Set for a memory-note proposal: Undo of the note's accept or drop. */
  readonly undo?: RetroUndo;
}

export interface RetroService {
  /** Every run, newest first. Operator only. */
  list(actor: Actor): Promise<RetroRunRecord[]>;
  get(actor: Actor, runId: string): Promise<RetroRunRecord>;
  /** The "Run now" button. Operator only; the run is the same as a scheduled one. */
  runNow(actor: Actor): Promise<RetroRunOutcome>;
  /**
   * Accepts one open proposal. `opened` is the operator's statement that the full preview was
   * opened; a tainted proposal is refused without it (`retro.needs_review`).
   */
  accept(
    actor: Actor,
    runId: string,
    proposalId: string,
    opts?: { readonly opened?: boolean },
  ): Promise<RetroDecision>;
  dismiss(actor: Actor, runId: string, proposalId: string): Promise<RetroDecision>;
  /** Writes the audit row of a finished run (the runner's `onRun`). */
  auditRun(run: RetroRunRecord, actor: Actor): Promise<void>;
}

export interface RetroServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly runner: Pick<RetroRunner, "run">;
  readonly audit: Pick<AuditService, "record">;
  readonly inbox: Pick<InboxService, "openResearch">;
  readonly evalDrafts: Pick<EvalDraftService, "create">;
  /** Opens the lesson review for a `lesson-draft` (spec 182); absent: such a proposal is refused. */
  readonly lessons?: RetroLessonCapture;
  /** Opens the Runbook change review for a `runbook-draft` (spec 183); absent: refused. */
  readonly runbooks?: RetroRunbookCapture;
  /**
   * The memory wiki (spec 185): a `memory-note` proposal's Accept and Dismiss are the note's Accept
   * and Drop, and its state is read from the note. Absent: such a proposal cannot be decided here.
   */
  readonly memory?: RetroMemoryDecider;
  /**
   * True when the caller (an API route) writes the audit row of a manual run, an accept and a
   * dismiss itself, with one row per call (spec 101); the service then writes only the rows of
   * scheduled runs. Default false: the service audits everything.
   */
  readonly auditedByCaller?: boolean;
}

export const createRetroService = (opts: RetroServiceOptions): RetroService => {
  const { store, clock, audit } = opts;

  const requireOperator = (actor: Actor, what: string): void => {
    if (actor.kind !== "operator")
      throw new GateError("not-operator", `only an operator can ${what}`);
  };

  const load = async (runId: string): Promise<RetroRunRecord> => {
    const run = await store.get<RetroRunRecord>("retro-run", runId);
    if (!run) throw new GateError("not-found", "no such retrospective run");
    if (!opts.memory) return run;
    return (await syncMemoryStates({ store, clock, memory: opts.memory }, [run]))[0] ?? run;
  };

  const memoryOf = (): RetroMemoryDecider => {
    if (!opts.memory) {
      throw new GateError(
        "retro.capture_off",
        "Memory is not configured, so this proposal cannot be decided.",
      );
    }
    return opts.memory;
  };

  const find = (run: RetroRunRecord, proposalId: string): RetroProposal => {
    const p = run.proposals.find((x) => x.id === proposalId);
    if (!p) throw new GateError("not-found", "no such proposal in that run");
    return p;
  };

  const decide = async (
    runId: string,
    proposalId: string,
    patch: Partial<RetroProposal>,
  ): Promise<{ run: RetroRunRecord; proposal: RetroProposal }> => {
    const prev = await load(runId);
    const next: RetroRunRecord = {
      ...prev,
      version: prev.version + 1,
      updatedAt: clock().toISOString(),
      proposals: prev.proposals.map((p) => (p.id === proposalId ? { ...p, ...patch } : p)),
    };
    try {
      await store.compareAndSet("retro-run", prev.id, prev.version, next);
    } catch (err) {
      if (isPortError(err, "VersionConflict")) {
        throw new GateError("retro.conflict", "The proposals changed; reload and try again.");
      }
      throw err;
    }
    return { run: next, proposal: find(next, proposalId) };
  };

  const auditDecision = async (
    actor: Actor,
    tool: "retrospective.accept" | "retrospective.dismiss",
    run: RetroRunRecord,
    p: RetroProposal,
    resultId: string | null,
  ): Promise<void> => {
    if (opts.auditedByCaller) return;
    await audit.record({
      actor,
      surface: "ui",
      tool,
      target: { runId: run.id, proposalId: p.id },
      args: {
        findingKey: p.key,
        miner: p.minerId,
        evidenceSeqs: p.evidence.map((e) => e.seq),
        tainted: p.tainted,
        ...(resultId ? { resultId } : {}),
      },
      outcome: "succeeded",
      kind: "change",
    });
  };

  const openProposal = async (actor: Actor, runId: string, proposalId: string) => {
    requireOperator(actor, "decide a retrospective proposal");
    const run = await load(runId);
    const p = find(run, proposalId);
    if (p.state !== "open") {
      throw new GateError("retro.not_open", `That proposal was already ${p.state}.`);
    }
    return { run, p };
  };

  return {
    list: async (actor) => {
      requireOperator(actor, "read the retrospective");
      const runs = await listRetroRuns(store);
      return opts.memory ? syncMemoryStates({ store, clock, memory: opts.memory }, runs) : runs;
    },

    get: async (actor, runId) => {
      requireOperator(actor, "read the retrospective");
      return load(runId);
    },

    runNow: async (actor) => {
      requireOperator(actor, "run the retrospective");
      return opts.runner.run(actor, "manual");
    },

    async accept(actor, runId, proposalId, o = {}) {
      const { p } = await openProposal(actor, runId, proposalId);
      if (p.action.kind === "memory-note") {
        // The note's own Accept: same needs-review and blocked rules, and its own Undo.
        const memory = memoryOf();
        const note = p.resultId === null ? null : await memory.get(p.resultId);
        if (note === null) throw new GateError("retro.not_open", "That note is no longer waiting.");
        if (memoryReviewOf(note) === "blocked") {
          throw new GateError(
            "memory.blocked",
            "The guard held this note back; it can only be dropped.",
          );
        }
        if (p.tainted && o.opened !== true) {
          throw new GateError(
            "retro.needs_review",
            "This proposal needs your review: open it and read the full preview first.",
          );
        }
        const done = await memory.accept(actor, note.id, {
          expectedVersion: note.version,
          ...(o.opened !== undefined ? { opened: o.opened } : {}),
        });
        const out = await decide(runId, proposalId, {
          state: "accepted",
          decidedAt: clock().toISOString(),
          decidedBy: actorKeyOf(actor),
          evidenceAtDecision: p.evidence.length,
          resultId: note.id,
        });
        await auditDecision(actor, "retrospective.accept", out.run, out.proposal, note.id);
        return { ...out, ...(done.undo ? { undo: done.undo } : {}) };
      }
      if (p.tainted && o.opened !== true) {
        throw new GateError(
          "retro.needs_review",
          "This proposal needs your review: open it and read the full preview first.",
        );
      }
      let resultId: string | null;
      if (p.action.kind === "research-item") {
        const a = p.action;
        const detail = await opts.inbox.openResearch(actor, {
          conversationId: a.conversationId,
          question: a.question,
          sourcesSearched: a.sourcesSearched,
          abstainReason: a.abstainReason,
          questions: a.questions,
        });
        resultId = detail.item.id;
      } else if (p.action.kind === "lesson-draft") {
        // Accepting only opens the lesson review, prefilled; the operator's confirmation there is
        // what writes the lesson (spec 182 D4, ADR-0051).
        if (!opts.lessons?.available()) {
          throw new GateError(
            "retro.capture_off",
            "Lesson capture is not configured, so this proposal cannot be opened.",
          );
        }
        try {
          resultId = (await opts.lessons.open(actor, p.action)).conversationId;
        } catch (err) {
          if (err instanceof Error && err.name === "QaError") {
            throw new GateError("retro.capture_failed", err.message);
          }
          throw err;
        }
      } else if (p.action.kind === "runbook-draft") {
        // Accepting only opens the Runbook change review, prefilled; the operator's confirmation
        // there is what opens the draft pull request (spec 183 D5, ADR-0051).
        if (!opts.runbooks?.available()) {
          throw new GateError(
            "retro.capture_off",
            "Runbook capture is not configured, so this proposal cannot be opened.",
          );
        }
        try {
          resultId = (await opts.runbooks.open(actor, p.action)).conversationId;
        } catch (err) {
          if (err instanceof Error && err.name === "QaError") {
            throw new GateError("retro.capture_failed", err.message);
          }
          throw err;
        }
      } else if (p.action.kind === "policy-hint") {
        // Noting a hint only records who noted it and when (the decision below). There is no
        // policy store here and no call that writes a policy: the operator copies the snippet
        // into their own policy file (spec 184 D4).
        resultId = null;
      } else {
        resultId = (await opts.evalDrafts.create(actor, p.action.request)).id;
      }
      const out = await decide(runId, proposalId, {
        state: "accepted",
        decidedAt: clock().toISOString(),
        decidedBy: actorKeyOf(actor),
        evidenceAtDecision: p.evidence.length,
        resultId,
      });
      await auditDecision(actor, "retrospective.accept", out.run, out.proposal, resultId);
      return out;
    },

    async dismiss(actor, runId, proposalId) {
      const { p } = await openProposal(actor, runId, proposalId);
      if (p.action.kind === "memory-note") {
        // The note's own Drop, with its Undo.
        const memory = memoryOf();
        const note = p.resultId === null ? null : await memory.get(p.resultId);
        if (note === null) throw new GateError("retro.not_open", "That note is no longer waiting.");
        const done = await memory.drop(actor, note.id, { expectedVersion: note.version });
        const out = await decide(runId, proposalId, {
          state: "dismissed",
          decidedAt: clock().toISOString(),
          decidedBy: actorKeyOf(actor),
          evidenceAtDecision: p.evidence.length,
        });
        await auditDecision(actor, "retrospective.dismiss", out.run, out.proposal, null);
        return { ...out, ...(done.undo ? { undo: done.undo } : {}) };
      }
      const out = await decide(runId, proposalId, {
        state: "dismissed",
        decidedAt: clock().toISOString(),
        decidedBy: actorKeyOf(actor),
        evidenceAtDecision: p.evidence.length,
      });
      await auditDecision(actor, "retrospective.dismiss", out.run, out.proposal, null);
      return out;
    },

    async auditRun(run, actor) {
      if (opts.auditedByCaller && run.trigger === "manual") return;
      await audit.record({
        actor,
        surface: actor.kind === "system" ? "system" : "ui",
        tool: "retrospective.run",
        target: { runId: run.id },
        args: {
          trigger: run.trigger,
          state: run.state,
          miners: run.miners,
          rowsRead: run.rowsRead,
          fromSeq: run.fromSeq,
          toSeq: run.toSeq,
          found: run.found,
          deduped: run.deduped,
          capped: run.capped,
          proposed: run.proposals.length,
          tainted: run.proposals.filter((p) => p.tainted).length,
        },
        outcome: run.state === "complete" ? "succeeded" : "failed",
        reason: run.reason,
        kind: "change",
      });
    },
  };
};
