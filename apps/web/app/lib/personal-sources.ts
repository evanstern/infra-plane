// Personal sources in the composers (spec 071 D4): which configured sources are personal, and the
// operator's per-conversation choice to search them. The choice lives in the browser only, for the
// page session: off for a new conversation, and kept for a conversation once a question was asked
// in it. Nothing here is sent unless the choice is on.
import type { SourceSettingsEntry } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { getSourceSettings } from "./api";

const chosen = new Map<string, boolean>();

/** The choice remembered for a conversation; off for a new one. */
export const personalChoice = (conversationId: string | null): boolean =>
  conversationId !== null && chosen.get(conversationId) === true;

/** Remembers the choice for a conversation. */
export function rememberPersonalChoice(conversationId: string, on: boolean): void {
  if (on) chosen.set(conversationId, true);
  else chosen.delete(conversationId);
}

/** Forgets every choice. For tests and for `resetSession`. */
export function resetPersonalChoices(): void {
  chosen.clear();
}

/**
 * The configured personal sources, read once when the composer mounts. Empty until read, and when
 * the read fails: the toggle is then absent, so a question is asked without personal sources.
 */
export function usePersonalSourceNames(): readonly string[] {
  const [names, setNames] = useState<readonly string[]>([]);
  useEffect(() => {
    let cancelled = false;
    getSourceSettings().then(
      (list) => {
        if (!cancelled) setNames(list.sources.filter(isPersonal).map((s) => s.name));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

const isPersonal = (s: SourceSettingsEntry): boolean => s.personal;

/** A source name as the Sources line shows it: "notes (personal)" when it was opted in. */
export const sourceLabel = (name: string, optedIn: readonly string[] | undefined): string =>
  optedIn?.includes(name) ? `${name} (personal)` : name;
