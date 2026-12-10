// Reads of answer records for the Q&A modules (spec 018, FR-002, FR-006): every read parses the
// stored record, so schema defaults apply and a malformed record fails by id.
import { type AnswerRecord, parseAnswerRecord } from "../domain/answer.js";
import type { RecordStorePort, RecordTx } from "../ports/record-store.js";

export const ANSWER_PAGE_LIMIT = 100;

export interface PageAnswersOptions {
  /** Page size. Default `ANSWER_PAGE_LIMIT`. */
  readonly limit?: number;
  /**
   * Called with the id of each record that fails the schema; the record is then skipped. When
   * absent, a record that fails the schema throws.
   */
  readonly onInvalid?: (id: string) => void;
}

/** Reads one answer record through the schema; null when absent. Works on a store or a transaction. */
export const getAnswerRecord = async (
  reader: Pick<RecordTx, "get">,
  id: string,
): Promise<AnswerRecord | null> => {
  const raw = await reader.get("answer", id);
  return raw === null ? null : parseAnswerRecord(raw);
};

/** Every answer record matching `where`, parsed, across all pages. */
export const pageAnswers = async (
  store: RecordStorePort,
  where: Record<string, string>,
  opts: PageAnswersOptions = {},
): Promise<AnswerRecord[]> => {
  const limit = opts.limit ?? ANSWER_PAGE_LIMIT;
  const out: AnswerRecord[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.query(
      "answer",
      { where },
      cursor === undefined ? { limit } : { limit, cursor },
    );
    for (const raw of page.items) {
      if (opts.onInvalid === undefined) {
        out.push(parseAnswerRecord(raw));
        continue;
      }
      try {
        out.push(parseAnswerRecord(raw));
      } catch {
        opts.onInvalid(raw.id);
      }
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return out;
};
