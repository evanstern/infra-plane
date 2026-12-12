// UI intents in the browser (spec 042, ADR-0025 item 8, SPEC 11.9). The core records an intent and
// the stream carries it as a `data-ui-intent` part; this module applies it, but only if the page
// on screen registered a handler for it, so a view that does not declare an intent ignores it.
// Applying writes nothing on the server. Every applied intent has an undo, shown on the view
// action line in the conversation, and the page shows its own ("Clear").
import type { UiIntent, UiIntentPart } from "@infra-plane/contracts";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

type InputOf<K extends UiIntent> = Extract<UiIntentPart, { intent: K }>["input"];

/** What a handler returns: the line to show and how to reverse it, or why it refused. */
export type IntentResult = { text: string; undo?: () => void } | { refused: string };

export type IntentHandlers = { [K in UiIntent]?: (input: InputOf<K>) => IntentResult };

export interface IntentOutcome {
  state: "applied" | "refused" | "undone";
  text: string;
  undo?: () => void;
}

const registered: { id: number; handlers: IntentHandlers }[] = [];
let nextId = 0;
const outcomes = new Map<string, IntentOutcome>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version += 1;
  for (const l of listeners) l();
};

/** Registers a page's handlers; the latest registration of an intent wins. Returns the way out. */
export function registerIntentHandlers(handlers: IntentHandlers): () => void {
  const id = ++nextId;
  registered.push({ id, handlers });
  return () => {
    const i = registered.findIndex((r) => r.id === id);
    if (i >= 0) registered.splice(i, 1);
  };
}

function handlerFor(intent: UiIntent): ((input: never) => IntentResult) | null {
  for (let i = registered.length - 1; i >= 0; i--) {
    const h = registered[i]?.handlers[intent];
    if (h) return h as (input: never) => IntentResult;
  }
  return null;
}

/**
 * Applies one intent, once per `key` (a turn and call id). A page without a handler, or a handler
 * that refuses, leaves a line saying nothing changed.
 */
export function applyUiIntent(key: string, part: UiIntentPart): void {
  if (outcomes.has(key)) return;
  const handler = handlerFor(part.intent);
  let outcome: IntentOutcome;
  if (!handler) {
    outcome = { state: "refused", text: `Not applied: this page does not support ${part.intent}.` };
  } else {
    try {
      const r = handler(part.input as never);
      outcome =
        "refused" in r
          ? { state: "refused", text: `Not applied: ${r.refused}` }
          : { state: "applied", text: r.text, ...(r.undo ? { undo: r.undo } : {}) };
    } catch {
      outcome = { state: "refused", text: `Not applied: the page could not apply ${part.intent}.` };
    }
  }
  outcomes.set(key, outcome);
  emit();
}

/** Reverses an applied intent from the conversation's action line. */
export function undoUiIntent(key: string): void {
  const o = outcomes.get(key);
  if (o?.state !== "applied") return;
  o.undo?.();
  outcomes.set(key, { state: "undone", text: o.text });
  emit();
}

/** Forgets every outcome and handler. For tests. */
export function resetUiIntents(): void {
  outcomes.clear();
  registered.length = 0;
  emit();
}

/** The outcome of a key without subscribing. For tests. */
export const getUiIntentOutcome = (key: string): IntentOutcome | null => outcomes.get(key) ?? null;

export function useIntentOutcome(key: string): IntentOutcome | null {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
  return outcomes.get(key) ?? null;
}

/**
 * A page declares the intents it performs. The handlers may close over fresh state on every
 * render: the registration is made once and calls the latest. `enabled` false registers nothing.
 */
export function useUiIntentHandlers(handlers: IntentHandlers, enabled = true): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  const names = (Object.keys(handlers) as UiIntent[]).sort().join(",");
  // A layout effect, so the handlers are registered in the same commit that puts the page on
  // screen: an intent arriving after first paint is never dropped for want of a passive effect.
  useLayoutEffect(() => {
    if (!enabled) return;
    const wrapped: Record<string, unknown> = {};
    for (const name of names.split(",").filter(Boolean)) {
      wrapped[name] = (input: unknown) => {
        const h = latest.current[name as UiIntent] as ((i: unknown) => IntentResult) | undefined;
        return h ? h(input) : { refused: "this page cannot do that now." };
      };
    }
    return registerIntentHandlers(wrapped as IntentHandlers);
  }, [names, enabled]);
}
