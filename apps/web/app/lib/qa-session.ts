// The page session's stored turns: each conversation's past turns as the server has them, kept at
// module level. Turns streamed in this page live in the chats of qa-chat.ts and are merged over
// these when shown. Lives in the browser only; it is never filled on the server. A reload empties
// it; `loadHistory` brings the stored turns back (spec 007, US4).
import { useSyncExternalStore } from "react";
import { resetPersonalSourceNames } from "./personal-sources";
import { resetChats } from "./qa-chat";
import { resetFreshness } from "./qa-freshness";
import { getConversation, isFinal, turnFromAnswer } from "./qa-review";
import type { TurnState } from "./qa-turn";

export type Conversations = Readonly<Record<string, readonly TurnState[]>>;

let state: Conversations = {};
const listeners = new Set<() => void>();

const emit = (): void => {
  for (const l of listeners) l();
};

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
      const fetched = conversation.turns;
      state = { ...state, [conversationId]: fetched.map(turnFromAnswer) };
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
 * Loads a conversation's stored turns. The page merges them with the turns streamed in this page
 * session; a streamed turn wins over its stored copy (same answer id). While a stored turn is not final, it refetches every 3 s, up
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

export function usePastTurns(conversationId: string | null): readonly TurnState[] {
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
  resetChats();
  resetPersonalSourceNames();
  emit();
}
