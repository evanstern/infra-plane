// Personal sources are a label (spec 071 D4): a configured source is searched for every question,
// and the Sources line marks the personal ones. Which sources are personal is read from the
// configured sources (Settings > Sources), once per page session.
import { useEffect, useState } from "react";
import { getSourceSettings } from "./api";

let names: Promise<readonly string[]> | null = null;

/** The configured personal sources' names, read once. A failed read is empty and tried again later. */
function loadPersonalSourceNames(): Promise<readonly string[]> {
  names ??= getSourceSettings().then(
    (list) => list.sources.filter((s) => s.personal).map((s) => s.name),
    () => {
      names = null;
      return [];
    },
  );
  return names;
}

/** Forgets the read names. For tests and for `resetSession`. */
export function resetPersonalSourceNames(): void {
  names = null;
}

/** The configured personal sources' names; empty until read, and when the read fails. */
export function usePersonalSourceNames(): readonly string[] {
  const [list, setList] = useState<readonly string[]>([]);
  useEffect(() => {
    let cancelled = false;
    void loadPersonalSourceNames().then((n) => {
      if (!cancelled) setList(n);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return list;
}

/** A source name as the Sources line shows it: "notes (personal)" for a personal source. */
export const sourceLabel = (name: string, personal: readonly string[]): string =>
  personal.includes(name) ? `${name} (personal)` : name;
