// The page session's Q&A state: conversations and their turns, kept at module level so a turn's
// stream survives the move from /ask to /ask/:id. Lives in the browser only; it is never filled
// on the server. A reload empties it; `loadHistory` brings the stored turns back (spec 007, US4).
import { useSyncExternalStore } from "react";
import { resetFreshness } from "./qa-freshness";
import { getConversation, PAST_KEY, turnFromAnswer } from "./qa-review";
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
 * refusal, such as `turn_limit` or `turn_running`.
 */
export function ask(
  question: string,
  conversationId: string | null,
  csrf: string | null,
): Promise<string> {
  const key = `turn-${++counter}`;
  return new Promise<string>((resolve, reject) => {
    let id: string | null = null;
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
        if (!id) reject(err);
        // After the turn event the stream ended badly: the close below marks the turn interrupted.
      })
      .finally(() => {
        if (id) update(id, key, closeTurn);
      });
  });
}

export type HistoryStatus = "loading" | "ready" | "error";
let history: Readonly<Record<string, HistoryStatus>> = {};
const loading = new Map<string, Promise<void>>();

/**
 * Loads a conversation's stored turns and merges them with the turns streamed in this page
 * session. A streamed turn wins over its stored copy (same answer id), so a turn that is still
 * streaming keeps its live state. Resolves when the merge is done; never rejects.
 */
export function loadHistory(conversationId: string): Promise<void> {
  const running = loading.get(conversationId);
  if (running) return running;
  history = { ...history, [conversationId]: "loading" };
  emit();
  const p = getConversation(conversationId).then(
    (conversation) => {
      const live = (state[conversationId] ?? []).filter((t) => !t.key.startsWith(PAST_KEY));
      const liveIds = new Set(live.map((t) => t.answerId));
      const past = conversation.turns.filter((a) => !liveIds.has(a.answerId)).map(turnFromAnswer);
      const order = (t: TurnState): number => t.turn ?? Number.MAX_SAFE_INTEGER;
      state = {
        ...state,
        [conversationId]: [...past, ...live].sort((a, b) => order(a) - order(b)),
      };
      history = { ...history, [conversationId]: "ready" };
      emit();
    },
    () => {
      history = { ...history, [conversationId]: "error" };
      emit();
    },
  );
  const done = p.finally(() => loading.delete(conversationId));
  loading.set(conversationId, done);
  return done;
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
  resetFreshness();
  emit();
}
