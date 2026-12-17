// Builds the answer stream's wire frames for the web tests (spec 028). The tests describe a turn as
// its steps, `[name, data]` pairs: turn, sources, tool, sentence, verdict, abstain, error, done. This
// writes them as the AI SDK UI message stream protocol v1 the endpoint sends: `start`,
// `data-sources`, `data-sentence` (a verdict is its sentence sent again with the citation's level 3
// filled in), `data-abstain`, `error` and `finish`, one `data:` frame each. Data that is malformed
// stays malformed in the chunk, so the tests that feed a parser bad frames still do.
// biome-ignore-all lint/suspicious/noExplicitAny: fixtures carry deliberately malformed data
export type Step = [string, any];

export function wireFrames(steps: Step[]): string {
  const sentences = new Map<number, any>();
  const chunks: unknown[] = [];
  for (const [name, d] of steps) {
    switch (name) {
      case "turn":
        chunks.push({
          type: "start",
          messageId: d.answerId,
          messageMetadata: { conversationId: d.conversationId, turn: d.turn },
        });
        break;
      case "sources":
        chunks.push({ type: "data-sources", id: "sources", data: d });
        break;
      case "sentence":
        sentences.set(d.index, d);
        chunks.push({ type: "data-sentence", id: `s${d.index}`, data: d });
        break;
      case "verdict": {
        const prior = sentences.get(d.sentenceIndex);
        if (!prior) break;
        const next = {
          ...prior,
          citations: prior.citations.map((c: any) =>
            c.handle === d.handle ? { ...c, level3: d.level3, level3Reason: d.reason ?? null } : c,
          ),
        };
        sentences.set(next.index, next);
        chunks.push({ type: "data-sentence", id: `s${next.index}`, data: next });
        break;
      }
      case "tool":
        chunks.push({ type: "data-tool", id: d.callId, data: d });
        break;
      case "display":
        chunks.push({ type: "data-display", id: d.id, data: d });
        break;
      case "confirmation":
        chunks.push({ type: "data-confirmation", id: d.id, data: d });
        break;
      case "ui-intent":
        chunks.push({ type: "data-ui-intent", id: d.callId, data: d });
        break;
      case "guard":
        chunks.push({ type: "data-guard", id: "guard", data: d });
        break;
      case "abstain":
        chunks.push({ type: "data-abstain", id: "abstain", data: d });
        break;
      case "error":
        chunks.push({ type: "error", errorText: `${d.code}: ${d.message}` });
        break;
      case "done":
        chunks.push({ type: "finish", messageMetadata: { cutOff: d.cutOff } });
        break;
      default:
        // A step the protocol has no chunk for: an unknown chunk type.
        chunks.push({ type: name, data: d });
    }
  }
  return chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("");
}

/** The closing frame of the stream. */
export const DONE_FRAME = "data: [DONE]\n\n";
