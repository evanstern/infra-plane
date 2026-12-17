// In-memory memory adapter (spec 179 D2): deterministic, used by tests and the demo. It keeps the
// history of drops only as far as Undo needs it.
import {
  acceptedNote,
  expiredNote,
  type MemoryAcceptOptions,
  type MemoryActing,
  type MemoryCapabilities,
  type MemoryChangeResult,
  type MemoryGuarded,
  type MemoryListOptions,
  type MemoryNote,
  type MemoryPage,
  type MemoryPort,
  type MemoryProposal,
  type MemoryState,
  newestFirst,
  newMemoryId,
  PortError,
  parseUndoToken,
  proposedNote,
  rankMemory,
  renewedNote,
  requireMemoryId,
  requireNote,
  restoredNote,
  unacceptedNote,
  undoToken,
  withinUndoWindow,
} from "@infra-plane/core";

export interface FakeMemory extends MemoryPort {
  /** Marks the adapter a fake, which a task world requires of every adapter (spec 170). */
  readonly fake: true;
  /** Every note in any state, for assertions. */
  all(): readonly MemoryNote[];
}

export const createFakeMemory = (opts: { readonly ids?: () => string } = {}): FakeMemory => {
  const notes = new Map<string, MemoryNote>();
  const dropped = new Map<string, { note: MemoryNote; at: Date }>();
  let changes = 0;
  let last: { id: string; at: string; subject: string } | null = null;
  const nextId = opts.ids ?? ((): string => newMemoryId());

  const note = (id: string): MemoryNote | null => {
    requireMemoryId(id);
    return notes.get(id) ?? null;
  };
  const record = (subject: string, at: Date): void => {
    changes += 1;
    last = { id: `fake-${changes}`, at: at.toISOString(), subject };
  };

  const port: FakeMemory = {
    fake: true,
    capabilities: (): MemoryCapabilities => ({ adapter: "fake" }),
    all: () => [...notes.values()],

    async propose(input: MemoryProposal) {
      const n = proposedNote(nextId(), input);
      notes.set(n.id, n);
      record(`memory: propose ${n.id}`, input.at);
      return n;
    },

    async get(id) {
      return note(id);
    },

    async list(o: MemoryListOptions): Promise<MemoryPage> {
      const limit = Math.min(Math.max(o.limit ?? 50, 1), 200);
      const all = [...notes.values()].filter((n) => n.state === o.state).sort(newestFirst);
      const start = o.cursor === undefined ? 0 : Number(o.cursor);
      if (!Number.isInteger(start) || start < 0) throw new PortError("Invalid", "bad cursor");
      const items = all.slice(start, start + limit);
      return { items, nextCursor: start + limit < all.length ? String(start + limit) : null };
    },

    async accept(id, o: MemoryAcceptOptions): Promise<MemoryChangeResult> {
      const next = acceptedNote(requireNote(note(id), "pending", o.expectedVersion), o);
      notes.set(id, next);
      record(`memory: accept ${id} (${o.by})`, o.at);
      return { id, note: next, undoToken: undoToken("accept", next.version) };
    },

    async drop(id, o: MemoryGuarded & MemoryActing): Promise<MemoryChangeResult> {
      const before = requireNote(note(id), "pending", o.expectedVersion);
      notes.delete(id);
      changes += 1;
      const ref = `c${changes}`;
      dropped.set(ref, { note: before, at: o.at });
      record(`memory: drop ${id} (${o.by})`, o.at);
      return { id, note: null, undoToken: undoToken("drop", before.version, ref) };
    },

    async renew(id, o: MemoryAcceptOptions): Promise<MemoryChangeResult> {
      const next = renewedNote(requireNote(note(id), "accepted", o.expectedVersion), o);
      notes.set(id, next);
      record(`memory: renew ${id} (${o.by})`, o.at);
      return { id, note: next, undoToken: null };
    },

    async undo(id, token, o) {
      const t = parseUndoToken(token);
      const cur = note(id);
      if (t.kind === "accept") {
        if (cur?.state !== "accepted" || cur.version !== t.version) {
          throw new PortError("Conflict", "the note changed since; there is nothing to undo");
        }
        if (!cur.acceptedAt || !withinUndoWindow(new Date(cur.acceptedAt), o.at, o.windowMs)) {
          throw new PortError("Invalid", "Undo is no longer offered");
        }
        const back = unacceptedNote(cur);
        notes.set(id, back);
        record(`memory: undo accept ${id} (${o.by})`, o.at);
        return back;
      }
      if (cur) throw new PortError("Conflict", "the note is back already");
      const ref = t.ref === null ? undefined : dropped.get(t.ref);
      if (!ref || ref.note.id !== id)
        throw new PortError("Invalid", "that undo token is not for this note");
      if (!withinUndoWindow(ref.at, o.at, o.windowMs)) {
        throw new PortError("Invalid", "Undo is no longer offered");
      }
      dropped.delete(t.ref ?? "");
      const back = restoredNote(ref.note);
      notes.set(id, back);
      record(`memory: undo drop ${id} (${o.by})`, o.at);
      return back;
    },

    async expire(now, by) {
      const ids: string[] = [];
      for (const n of [...notes.values()].sort(newestFirst).reverse()) {
        if (
          n.state === "accepted" &&
          n.expiresAt !== null &&
          Date.parse(n.expiresAt) <= now.getTime()
        ) {
          notes.set(n.id, expiredNote(n));
          ids.push(n.id);
          record(`memory: expire ${n.id} (${by})`, now);
        }
      }
      return ids;
    },

    async search(query, limit) {
      return rankMemory([...notes.values()], query, limit);
    },

    async currentVersion(id) {
      const n = note(id);
      return n?.state === "accepted" ? n.version : null;
    },

    async counts() {
      const c: Record<MemoryState, number> = { pending: 0, accepted: 0, expired: 0 };
      for (const n of notes.values()) c[n.state] += 1;
      return c;
    },

    async lastChange() {
      return last;
    },
  };
  return port;
};
