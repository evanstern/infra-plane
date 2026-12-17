// Multi round-trip requests on the relay (spec 175 D5). An upstream that needs more input returns
// `resultType: "input_required"` with `inputRequests`, a map of server-to-client requests. Their
// text is content an upstream wrote for the caller's user and model, so it passes the guard hook
// before it is relayed. Only the text is read here; the reply is relayed unchanged.

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The `method` of each input request, in key order (the audit names kinds, never text). */
export const inputRequestKinds = (inputRequests: unknown): string[] => {
  if (!isObject(inputRequests)) return [];
  return Object.values(inputRequests).map((r) =>
    isObject(r) && typeof r.method === "string" ? r.method : "unknown",
  );
};

const contentTexts = (content: unknown): string[] => {
  const items = Array.isArray(content) ? content : [content];
  return items.flatMap((c) => (isObject(c) && typeof c.text === "string" ? [c.text] : []));
};

/**
 * The text an input request puts in front of the user or the model: an elicitation's message, a
 * sampling request's system prompt and message text. A roots request has none.
 */
export const inputRequestTexts = (inputRequests: unknown): string[] => {
  if (!isObject(inputRequests)) return [];
  const out: string[] = [];
  for (const request of Object.values(inputRequests)) {
    if (!isObject(request) || !isObject(request.params)) continue;
    const p = request.params;
    if (typeof p.message === "string") out.push(p.message);
    if (typeof p.systemPrompt === "string") out.push(p.systemPrompt);
    if (Array.isArray(p.messages)) {
      for (const m of p.messages) if (isObject(m)) out.push(...contentTexts(m.content));
    }
  }
  return out.filter((t) => t !== "");
};
