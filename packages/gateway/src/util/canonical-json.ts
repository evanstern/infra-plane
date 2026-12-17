// A copy of the app's `canonicalJson` (spec 171 D4): the gateway hashes arguments with it, and the
// audit hash must not change when the gateway moves. `test/canonical-json.test.ts` pins its output
// for a fixed set of inputs; the app-side test (apps/server) compares it with the core's version.

/** Stable JSON: keys sorted, `undefined` and functions dropped, dates as ISO strings. */
export const canonicalJson = (value: unknown): string => {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const parts = Object.keys(obj)
    .sort()
    .filter((k) => obj[k] !== undefined && typeof obj[k] !== "function")
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
  return `{${parts.join(",")}}`;
};
