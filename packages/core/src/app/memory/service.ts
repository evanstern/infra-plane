// The memory service (spec 179 D4 to D6): what the assistant, an agent or an operator may do with
// notes. Proposing screens the text with the guard's memory stage and marks a note tainted when
// the turn was tainted or the guard flagged or blocked it. Accepting is the operator's own act:
// a tainted note only after they opened it, a blocked note never. Nothing here accepts on its own,
// and no audit row carries a note body, only ids and versions.
import {
  MEMORY_EXPIRING_DAYS,
  MEMORY_UNDO_WINDOW_MS,
  type MemoryAuditRef,
  type MemoryDraft,
  type MemoryNote,
  type MemoryProposer,
  type MemoryReview,
  type MemoryState,
  type MemoryStatus,
  memoryReviewOf,
} from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { GuardPort } from "../../ports/guard.js";
import type { MemoryChangeResult, MemoryPort } from "../../ports/memory.js";
import type { AuditService } from "../audit-service.js";
import { screenProposal } from "../guard/memory.js";
import type { TurnGuard } from "../guard/taint.js";

export interface MemoryProposeContext {
  readonly proposer: MemoryProposer;
  readonly conversationId?: string;
  readonly turnId?: string;
  /** The turn's guard: a tainted turn taints the note. */
  readonly turn?: TurnGuard;
  /** The audit rows the note cites. */
  readonly auditSeqs?: readonly MemoryAuditRef[];
  /**
   * The proposer's own screening verdict, kept beside the guard's (spec 185 D5): a flag taints the
   * note, a block holds it back so it can only be dropped. Used by the retrospective, whose
   * wording was already screened and whose evidence may have been in a tainted turn.
   */
  readonly hold?: {
    readonly decision: "flag" | "block";
    readonly reasons: readonly { readonly code: string; readonly message: string }[];
  };
}

export interface MemoryActionResult {
  readonly id: string;
  readonly note: MemoryNote | null;
  readonly undo: { readonly token: string; readonly until: string } | null;
}

export interface MemoryService {
  readonly adapter: string;
  readonly ttlDays: number;
  /** Files a pending note. Any signed-in actor; Cedar decides who may call the tool. */
  propose(
    actor: Actor,
    draft: MemoryDraft,
    ctx: MemoryProposeContext,
  ): Promise<{ note: MemoryNote; review: MemoryReview }>;
  get(actor: Actor, id: string): Promise<MemoryNote>;
  list(
    actor: Actor,
    opts: { state: MemoryState; limit?: number; cursor?: string },
  ): Promise<{ items: readonly MemoryNote[]; nextCursor: string | null }>;
  /** `opened` is the operator's statement that the full note and its provenance were opened. */
  accept(
    actor: Actor,
    id: string,
    opts: { expectedVersion: number; opened?: boolean },
  ): Promise<MemoryActionResult>;
  drop(actor: Actor, id: string, opts: { expectedVersion: number }): Promise<MemoryActionResult>;
  renew(actor: Actor, id: string, opts: { expectedVersion: number }): Promise<MemoryActionResult>;
  undo(actor: Actor, id: string, token: string): Promise<MemoryNote>;
  /** Moves notes past their expiry to expired and audits each; the daily tick calls it. */
  expireDue(): Promise<readonly string[]>;
  /** Every pending note, newest first (the Inbox). */
  pending(): Promise<readonly MemoryNote[]>;
  /** Accepted notes whose expiry falls within `days` of now, soonest first (the Inbox). */
  expiring(days?: number): Promise<readonly MemoryNote[]>;
  status(actor: Actor): Promise<MemoryStatus>;
}

export interface MemoryServiceOptions {
  readonly port: MemoryPort;
  readonly clock: () => Date;
  readonly ttlDays: number;
  readonly audit: Pick<AuditService, "record">;
  /** The guard chain; absent: proposals are not screened (a turn's own taint still counts). */
  readonly guard?: GuardPort | null;
  /** Where the notes live, for Settings. */
  readonly location?: string | null;
  readonly remote?: string | null;
  readonly push?: boolean;
}

const SYSTEM_ACTOR: Actor = { kind: "system" };
const DAY_MS = 86_400_000;
const PAGE = 200;
const MAX_PAGES = 50;

const requireOperator = (actor: Actor, what: string): void => {
  if (actor.kind !== "operator")
    throw new GateError("not-operator", `only an operator can ${what}`);
};

/** The text the guard screens: the note as it would be read back. */
export const proposalText = (d: Pick<MemoryDraft, "title" | "body" | "tags">): string =>
  [d.title, d.body, d.tags.join(" ")].filter((s) => s !== "").join("\n\n");

export const createMemoryService = (opts: MemoryServiceOptions): MemoryService => {
  const { port, clock, audit } = opts;

  const mapError = (err: unknown): never => {
    if (isPortError(err, "VersionConflict")) {
      throw new GateError("memory.conflict", "The note changed; reload and try again.");
    }
    if (isPortError(err, "Conflict")) {
      throw new GateError("memory.not_pending", "That note is not waiting for a decision.");
    }
    if (isPortError(err, "NotFound")) throw new GateError("not-found", "no such note");
    if (isPortError(err, "Invalid") && /undo/i.test(err.message)) {
      throw new GateError("memory.undo_expired", "Undo is no longer offered for this change.");
    }
    if (isPortError(err, "Invalid")) throw new GateError("bad-input", err.message);
    throw err;
  };

  const guarded = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      return mapError(err);
    }
  };

  const load = async (id: string): Promise<MemoryNote> => {
    const n = await guarded(() => port.get(id));
    if (!n) throw new GateError("not-found", "no such note");
    return n;
  };

  const withUndo = (r: MemoryChangeResult, at: Date): MemoryActionResult => ({
    id: r.id,
    note: r.note,
    undo:
      r.undoToken === null
        ? null
        : {
            token: r.undoToken,
            until: new Date(at.getTime() + MEMORY_UNDO_WINDOW_MS).toISOString(),
          },
  });

  const expiresAt = (at: Date): Date => new Date(at.getTime() + opts.ttlDays * DAY_MS);

  const all = async (state: MemoryState): Promise<MemoryNote[]> => {
    const out: MemoryNote[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await port.list({ state, limit: PAGE, ...(cursor ? { cursor } : {}) });
      out.push(...page.items);
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    return out;
  };

  return {
    adapter: port.capabilities().adapter,
    ttlDays: opts.ttlDays,

    async propose(actor, draft, ctx) {
      if (actor.kind === "anonymous")
        throw new GateError("not-operator", "sign in to propose a note");
      const at = clock();
      const screen = await screenProposal(opts.guard, proposalText(draft), {
        kind: "memory-proposal",
        id: ctx.proposer.kind === "operator" ? "operator" : ctx.proposer.id,
      });
      const turnTainted = ctx.turn?.taint() === "tainted";
      const verdicts = [
        ...(ctx.hold
          ? [
              {
                decision: ctx.hold.decision,
                reasons: [...ctx.hold.reasons],
                spans: [],
                adapter: "retrospective",
                ms: 0,
              },
            ]
          : []),
        ...(screen.decision === "pass"
          ? []
          : [
              {
                decision: screen.decision,
                reasons: [...screen.reasons],
                spans: [],
                adapter: "memory",
                ms: 0,
              },
            ]),
        ...(turnTainted
          ? [
              {
                decision: "flag" as const,
                reasons: [...(ctx.turn?.reasons() ?? [])],
                spans: [],
                adapter: "turn",
                ms: 0,
              },
            ]
          : []),
      ];
      const note = await guarded(() =>
        port.propose({
          draft,
          by: actorKeyOf(actor),
          at,
          provenance: {
            proposer: ctx.proposer,
            ...(ctx.conversationId ? { conversationId: ctx.conversationId } : {}),
            ...(ctx.turnId ? { turnId: ctx.turnId } : {}),
            auditSeqs: [...(ctx.auditSeqs ?? [])],
            tainted: turnTainted || screen.decision !== "pass" || ctx.hold !== undefined,
            verdicts,
          },
        }),
      );
      return { note, review: memoryReviewOf(note) };
    },

    async get(actor, id) {
      requireOperator(actor, "read notes");
      return load(id);
    },

    async list(actor, o) {
      requireOperator(actor, "read notes");
      return guarded(() => port.list(o));
    },

    async accept(actor, id, o) {
      requireOperator(actor, "accept a note");
      const note = await load(id);
      if (note.state === "pending") {
        const review = memoryReviewOf(note);
        if (review === "blocked") {
          throw new GateError(
            "memory.blocked",
            "The guard held this note back; it can only be dropped.",
          );
        }
        if (review === "needs-review" && o.opened !== true) {
          throw new GateError(
            "memory.needs_review",
            "This note needs your review: open it and read the full note first.",
          );
        }
      }
      const at = clock();
      return withUndo(
        await guarded(() =>
          port.accept(id, {
            expectedVersion: o.expectedVersion,
            by: actorKeyOf(actor),
            at,
            expiresAt: expiresAt(at),
          }),
        ),
        at,
      );
    },

    async drop(actor, id, o) {
      requireOperator(actor, "drop a note");
      const at = clock();
      return withUndo(
        await guarded(() =>
          port.drop(id, { expectedVersion: o.expectedVersion, by: actorKeyOf(actor), at }),
        ),
        at,
      );
    },

    async renew(actor, id, o) {
      requireOperator(actor, "renew a note");
      const at = clock();
      return withUndo(
        await guarded(() =>
          port.renew(id, {
            expectedVersion: o.expectedVersion,
            by: actorKeyOf(actor),
            at,
            expiresAt: expiresAt(at),
          }),
        ),
        at,
      );
    },

    async undo(actor, id, token) {
      requireOperator(actor, "undo a note change");
      return guarded(() =>
        port.undo(id, token, {
          by: actorKeyOf(actor),
          at: clock(),
          windowMs: MEMORY_UNDO_WINDOW_MS,
        }),
      );
    },

    async expireDue() {
      const now = clock();
      const ids = await port.expire(now, actorKeyOf(SYSTEM_ACTOR));
      for (const id of ids) {
        const n = await port.get(id).catch(() => null);
        await audit.record({
          actor: SYSTEM_ACTOR,
          surface: "system",
          tool: "memory.expire",
          target: { noteId: id },
          args: { noteId: id, ...(n ? { version: n.version } : {}) },
          outcome: "succeeded",
          kind: "change",
        });
      }
      return ids;
    },

    pending: () => all("pending"),

    async expiring(days = MEMORY_EXPIRING_DAYS) {
      const limit = clock().getTime() + days * DAY_MS;
      return (await all("accepted"))
        .filter((n) => n.expiresAt !== null && Date.parse(n.expiresAt) <= limit)
        .sort((a, b) => Date.parse(a.expiresAt ?? "") - Date.parse(b.expiresAt ?? ""));
    },

    async status(actor) {
      requireOperator(actor, "read the memory status");
      return {
        enabled: true,
        adapter: port.capabilities().adapter,
        location: opts.location ?? null,
        remote: opts.remote ?? null,
        push: opts.push ?? false,
        lastCommit: await port.lastChange(),
        counts: await port.counts(),
        ttlDays: opts.ttlDays,
      };
    },
  };
};
