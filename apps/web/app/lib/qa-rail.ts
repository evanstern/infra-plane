// The data of the History rail on the Ask screen (spec 029): the first page of the conversation list,
// newest first, loaded in the browser after mount and refreshed when a turn is claimed. Nothing
// here runs during server rendering, so the age labels cannot differ between server and browser.
import type { RailItem } from "@infra-plane/ui/components/ds/conversation-rail";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ConversationSummary, listConversations } from "./qa-review";

export type RailStatus = "loading" | "ready" | "error";

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** "Today", "Yesterday", a weekday within the week, "Last week", then the date. Local calendar days. */
export function railAge(iso: string, nowMs: number): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const days = Math.round((startOfDay(nowMs) - startOfDay(then)) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return new Date(then).toLocaleDateString(undefined, { weekday: "short" });
  if (days < 14) return "Last week";
  return new Date(then).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export const railTurns = (count: number): string => `${count} ${count === 1 ? "turn" : "turns"}`;

/** Newest first by last activity. The API already sorts; this keeps the rail right if it ever does not. */
export function newestFirst(items: readonly ConversationSummary[]): ConversationSummary[] {
  return [...items].sort((a, b) => Date.parse(b.lastTurnAt) - Date.parse(a.lastTurnAt));
}

/** A conversation as the rail shows it. Reads the clock, so call it from an event or an effect. */
export function toRailItem(c: ConversationSummary, nowMs: number): RailItem {
  return {
    id: c.conversationId,
    href: `/ask/${encodeURIComponent(c.conversationId)}`,
    title: c.firstQuestion,
    age: railAge(c.lastTurnAt, nowMs),
    turns: railTurns(c.turnCount),
  };
}

/** The first page of conversations for the rail, and a way to load it again. */
export function useRailConversations(): {
  items: readonly RailItem[];
  status: RailStatus;
  refresh: () => void;
} {
  const [items, setItems] = useState<readonly RailItem[]>([]);
  const [status, setStatus] = useState<RailStatus>("loading");
  // Only the newest request may write: an older, slower answer must not overwrite a refresh.
  const latest = useRef(0);
  const mounted = useRef(true);
  const shown = useRef(0);
  const load = useCallback(() => {
    const request = ++latest.current;
    listConversations().then(
      (page) => {
        if (!mounted.current || request !== latest.current) return;
        shown.current = page.items.length;
        setItems(newestFirst(page.items).map((c) => toRailItem(c, Date.now())));
        setStatus("ready");
      },
      () => {
        if (!mounted.current || request !== latest.current) return;
        // A failed refresh keeps the list the reader already has.
        if (shown.current === 0) setStatus("error");
      },
    );
  }, []);
  useEffect(() => {
    mounted.current = true;
    load();
    return () => {
      mounted.current = false;
    };
  }, [load]);
  return { items, status, refresh: load };
}
