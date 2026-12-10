// The page session's Q&A state: conversations and their turns, kept at module level so a turn's
// stream survives the move from /ask to /ask/:id. Lives in the browser only; it is never filled
// on the server. A reload empties it; `loadHistory` brings the stored turns back (spec 007, US4).
import { useSyncExternalStore } from "react";
import { resetFreshness } from "./qa-freshness";
import { getConversation, isFinal, PAST_KEY, turnFromAnswer } from "./qa-review";
import {
  applyEvent,
  closeTurn,
  newTurn,
  type QaStreamEvent,
  streamTurn,
  type TurnState,
} from "./qa-stream";

export type Conversations = Readonly<Record<string, readonly TurnState[]>>;

let state: Conversations = {};
const listeners = new Set<() => void>();
let counter = 0;

const emit = (): void => {
  for (const l of listeners) l();
};

function update(conversationId: string, key: string, fn: (t: TurnState) => TurnState): void {
  const turns = state[conversationId];
  if (!turns) return;
  state = { ...state, [conversationId]: turns.map((t) => (t.key === key ? fn(t) : t)) };
  emit();
}

/**
 * Asks a question. Resolves with the conversation id once the server has claimed the turn (the
 * `turn` event); the answer then keeps streaming into the store. Rejects with an ApiError on a
 * refusal, such as `turn-limit` or `turn-running`, and with an Error when the stream ends before
 * the `turn` event.
 */
export function ask(
  question: string,
  conversationId: string | null,
  csrf: string | null,
): Promise<string> {
  const key = `turn-${++counter}`;
  return new Promise<string>((resolve, reject) => {
    let id: string | null = null;
    let rejected = false;
    const onEvent = (e: QaStreamEvent): void => {
      if (e.type === "turn") {
        id = e.data.conversationId;
        const turn = applyEvent(newTurn(key, question), e);
        state = { ...state, [id]: [...(state[id] ?? []), turn] };
        emit();
        resolve(id);
        return;
      }
      if (id) update(id, key, (t) => applyEvent(t, e));
    };
    streamTurn({ question, conversationId }, csrf, onEvent)
      .catch((err: unknown) => {
        if (!id) {
          rejected = true;
          reject(err);
        }
        // After the turn event the stream ended badly: the close below marks the turn interrupted.
      })
      .finally(() => {
        if (id) update(id, key, closeTurn);
        else if (!rejected)
          reject(new Error("The stream ended before the server claimed the turn."));
      });
  });
}

export type HistoryStatus = "loading" | "ready" | "error";
let history: Readonly<Record<string, HistoryStatus>> = {};
const loading = new Map<string, Promise<void>>();

const POLL_MS = 3000;
const POLL_MAX = 40;
const watching = new Set<string>();
const pollTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pollCounts = new Map<string, number>();

/** Stops polling a conversation. Call it when the page leaves the conversation. */
export function stopHistory(conversationId: string): void {
  watching.delete(conversationId);
  const t = pollTimers.get(conversationId);
  if (t !== undefined) clearTimeout(t);
  pollTimers.delete(conversationId);
  pollCounts.delete(conversationId);
}

function fetchHistory(conversationId: string, poll: boolean): Promise<void> {
  const running = loading.get(conversationId);
  if (running) return running;
  if (!poll) {
    history = { ...history, [conversationId]: "loading" };
    emit();
  }
  const p = getConversation(conversationId).then(
    (conversation) => {
      const live = (state[conversationId] ?? []).filter((t) => !t.key.startsWith(PAST_KEY));
      const liveIds = new Set(live.map((t) => t.answerId));
      const fetched = conversation.turns.filter((a) => !liveIds.has(a.answerId));
      const past = fetched.map(turnFromAnswer);
      const order = (t: TurnState): number => t.turn ?? Number.MAX_SAFE_INTEGER;
      state = {
        ...state,
        [conversationId]: [...past, ...live].sort((a, b) => order(a) - order(b)),
      };
      history = { ...history, [conversationId]: "ready" };
      emit();
      const count = pollCounts.get(conversationId) ?? 0;
      if (watching.has(conversationId) && !fetched.every(isFinal) && count < POLL_MAX) {
        pollTimers.set(
          conversationId,
          setTimeout(() => {
            pollTimers.delete(conversationId);
            pollCounts.set(conversationId, count + 1);
            void fetchHistory(conversationId, true);
          }, POLL_MS),
        );
      }
    },
    () => {
      if (!poll) {
        history = { ...history, [conversationId]: "error" };
        emit();
      }
    },
  );
  const done = p.finally(() => loading.delete(conversationId));
  loading.set(conversationId, done);
  return done;
}

/**
 * Loads a conversation's stored turns and merges them with the turns streamed in this page
 * session. A streamed turn wins over its stored copy (same answer id), so a turn that is still
 * streaming keeps its live state. While a stored turn is not final, it refetches every 3 s, up
 * to 40 times, until `stopHistory`. Resolves when the first merge is done; never rejects.
 */
export function loadHistory(conversationId: string): Promise<void> {
  if (!watching.has(conversationId)) pollCounts.set(conversationId, 0);
  watching.add(conversationId);
  return fetchHistory(conversationId, false);
}

export function useHistory(conversationId: string | null): HistoryStatus | null {
  const all = useSyncExternalStore(
    subscribe,
    () => history,
    () => history,
  );
  return conversationId ? (all[conversationId] ?? null) : null;
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useTurns(conversationId: string | null): readonly TurnState[] {
  const all = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  return (conversationId ? all[conversationId] : undefined) ?? EMPTY;
}

const EMPTY: readonly TurnState[] = [];

/** For tests. */
export function resetSession(): void {
  state = {};
  history = {};
  loading.clear();
  for (const t of pollTimers.values()) clearTimeout(t);
  pollTimers.clear();
  pollCounts.clear();
  watching.clear();
  resetFreshness();
  emit();
}
