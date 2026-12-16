// The shape every Estate report takes (spec 158): one sentence, Needs you and All, and rows that
// say what is wrong in words. Shared by the Backups report and the reports that follow it.

export type ReportTab = "needs" | "all";

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/**
 * "6 of 9 subjects are backed up with a restore proved. 3 need you." `state` is the phrase for a
 * subject in order; the words adjust for zero and one.
 */
export function reportSentence(input: {
  inOrder: number;
  total: number;
  needs: number;
  noun: string;
  state: string;
  /** The verb before `state`, for one and for many; "is" and "are" when not given. */
  verbs?: readonly [string, string];
}): string {
  const { inOrder, total, needs, noun, state, verbs = ["is", "are"] } = input;
  if (total === 0) return `No ${noun}s yet.`;
  const verb = plural(total, verbs[0], verbs[1]);
  const first = `${inOrder} of ${total} ${noun}${total === 1 ? "" : "s"} ${verb} ${state}.`;
  const second =
    needs === 0 ? "Nothing needs you." : `${needs} ${plural(needs, "needs", "need")} you.`;
  return `${first} ${second}`;
}

const defaultTab = (needsCount: number): ReportTab => (needsCount > 0 ? "needs" : "all");

/** The open tab: `?tab=needs|all` when given, else Needs you, or All when nothing needs you. */
export function reportTab(search: URLSearchParams, needsCount: number): ReportTab {
  const value = search.get("tab");
  if (value === "all" || value === "needs") return value;
  return defaultTab(needsCount);
}

/** The search for choosing `tab`: the default tab leaves no param, so Back and links stay short. */
export function nextTabSearch(
  search: URLSearchParams,
  tab: ReportTab,
  needsCount: number,
): URLSearchParams {
  const next = new URLSearchParams(search);
  if (tab === defaultTab(needsCount)) next.delete("tab");
  else next.set("tab", tab);
  return next;
}

/** Several reasons as one sentence, in the order given (most urgent first). */
export function joinWhatIsWrong(parts: readonly string[]): string {
  const clean = parts.map((p) => p.trim().replace(/\.+$/, "")).filter((p) => p.length > 0);
  return clean.length === 0 ? "" : `${clean.join(". ")}.`;
}

/** The newest of several ISO times, ignoring nulls; null when none is given. */
export function latestRead(times: readonly (string | null | undefined)[]): string | null {
  let best: string | null = null;
  for (const t of times) {
    if (t && (best === null || Date.parse(t) > Date.parse(best))) best = t;
  }
  return best;
}
