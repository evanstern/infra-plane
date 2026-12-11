// Stored tool results (spec 039, ADR-0024 decision 11). A succeeded tool step keeps its redacted
// structured result on the answer record so a display block can be built from it by handle and
// shown again later. The result is server-only: it never leaves in a view, a stream part or an
// MCP result. The step view carries a redacted, 16 KB copy as `rawResult` for the "Raw result"
// disclosure, nothing else.
import type { ToolStepView } from "@infra-plane/contracts";
import type { ToolCallRecord } from "../domain/answer.js";
import { redact, redactSecrets } from "../domain/redact.js";

/** Bytes of redacted JSON a stored result keeps. */
export const STORED_RESULT_CAP = 256 * 1024;
/** Characters of redacted JSON the step view's raw result keeps. */
export const RAW_RESULT_CAP = 16 * 1024;
export const RAW_CUT_MARKER = "\n[cut: the result was longer than 16 KB]";

/** Deep redaction of keys and of credential-shaped substrings in strings. */
export const redactResult = (value: unknown): unknown => {
  const json = JSON.stringify(redact(value));
  if (json === undefined) return null;
  return JSON.parse(redactSecrets(json));
};

const sizeOf = (v: unknown): number => JSON.stringify(v)?.length ?? 0;

/**
 * The redacted result, within the cap. Over the cap the largest array field loses its tail until
 * the whole fits (the part that parses), and `cut` is true; a value with nothing to trim is null.
 */
export const storeResult = (value: unknown): { result: unknown; cut: boolean } => {
  let result = redactResult(value);
  if (sizeOf(result) <= STORED_RESULT_CAP) return { result, cut: false };
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    return { result: null, cut: true };
  }
  const obj = { ...(result as Record<string, unknown>) };
  while (sizeOf(obj) > STORED_RESULT_CAP) {
    let key: string | null = null;
    let longest = 0;
    for (const [k, v] of Object.entries(obj)) {
      if (Array.isArray(v) && v.length > longest) {
        key = k;
        longest = v.length;
      }
    }
    if (key === null || longest === 0) return { result: null, cut: true };
    obj[key] = (obj[key] as unknown[]).slice(0, Math.floor(longest / 2));
  }
  result = obj;
  return { result, cut: true };
};

/** The raw result for a step view: redacted JSON, cut at 16 KB. */
export const rawResultOf = (result: unknown): string => {
  const json = redactSecrets(JSON.stringify(redact(result), null, 2) ?? "null");
  return json.length > RAW_RESULT_CAP ? json.slice(0, RAW_RESULT_CAP) + RAW_CUT_MARKER : json;
};

/** A stored step as a view: no `result`, `resultCut` or `asOf`; the capped raw result instead. */
export const stepViewOf = (rec: ToolCallRecord): ToolStepView => {
  const { result, resultCut: _cut, asOf: _asOf, ...view } = rec;
  return rec.state === "succeeded" && result !== undefined
    ? { ...view, rawResult: rawResultOf(result) }
    : view;
};
