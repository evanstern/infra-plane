// The Storage report in words (spec 159): what each store says, which stores need the operator, and
// the sentence. Pure; no React. Built on the subject rows of `~/lib/storage`.
import { joinWhatIsWrong, reportSentence } from "~/lib/report-shape";
import { forecastText, type SubjectView, sortSubjects } from "~/lib/storage";

const unreachable = (s: SubjectView, down: ReadonlySet<string>): boolean =>
  s.instance !== null && down.has(s.instance);

/**
 * What is wrong with a store, in words: its instance cannot be reached, it is full, or it fills on
 * a date. Empty when it has room (or too little history to say).
 */
export function storageWords(s: SubjectView, down: ReadonlySet<string>): string {
  const parts: string[] = [];
  if (unreachable(s, down)) {
    parts.push(`Its storage instance ${s.instance} cannot be reached`, "Showing its last read");
  }
  if (s.capacity === "full" || s.capacity === "filling") {
    parts.push(forecastText({ state: s.capacity, fillDate: s.fillDate, samples: 0, spanDays: 0 }));
  }
  return joinWhatIsWrong(parts);
}

/** The stores that need the operator: full, filling, or read from an instance that is down. */
export function storageNeeds(
  subjects: readonly SubjectView[],
  down: ReadonlySet<string>,
): SubjectView[] {
  return sortSubjects(subjects).filter(
    (s) => s.capacity === "full" || s.capacity === "filling" || unreachable(s, down),
  );
}

/** "3 of 4 stores have room. 1 needs you." */
export function storageSentence(subjects: readonly SubjectView[], needs: number): string {
  return reportSentence({
    inOrder: subjects.length - needs,
    total: subjects.length,
    needs,
    noun: "store",
    state: "room",
    verbs: ["has", "have"],
  });
}
