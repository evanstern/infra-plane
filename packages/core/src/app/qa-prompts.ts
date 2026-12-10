// Prompts for the answering model and the level-3 judge (research R3, R6, R7; ADR-0010).
import type { ChatMessage } from "../ports/llm-provider.js";

/** The single line the model writes when no chunk supports an answer (R6). */
export const NO_SUPPORTED_ANSWER = "NO_SUPPORTED_ANSWER";

export const SYSTEM_PROMPT = [
  "You answer questions about an infrastructure environment using only the numbered sources supplied in the user message.",
  "Each source is labelled [S<number>] and states its origin and kind.",
  "Rules:",
  "1. After every claim, write the marker of the source that supports it, exactly as [S3]. Use only markers that appear in the supplied sources. Write no other bracket form.",
  "2. Use only the supplied sources. Never answer from memory, and never invent a marker.",
  "3. Sources labelled `live` describe the running system right now. When a `live` source disagrees with a document, say that they disagree and follow the live source.",
  "4. When you quote a source, copy the words exactly, inside double quotes.",
  `5. When no supplied source supports an answer, reply with the single line ${NO_SUPPORTED_ANSWER} and nothing else.`,
  "6. Be brief. Write plain sentences, each ending with its marker.",
].join("\n");

export interface PromptChunk {
  readonly handle: string;
  readonly source: string;
  readonly title: string;
  readonly kind: "document" | "live";
  /** Version of the source item when it was fetched. */
  readonly version: string;
  readonly text: string;
}

export interface PriorTurn {
  readonly question: string;
  /** The answer as released, markers kept. */
  readonly answer: string;
}

const renderChunk = (c: PromptChunk): string =>
  `[${c.handle}] kind=${c.kind} source=${c.source} title=${JSON.stringify(c.title)} version=${c.version}\n${c.text}`;

/** System rules, earlier turns as chat history (never as sources), then sources and the question. */
export const buildAnswerMessages = (input: {
  readonly question: string;
  /** Carried chunks first, then new ones. */
  readonly chunks: readonly PromptChunk[];
  readonly history: readonly PriorTurn[];
}): ChatMessage[] => {
  const messages: ChatMessage[] = [{ role: "system", content: SYSTEM_PROMPT }];
  for (const turn of input.history) {
    messages.push({ role: "user", content: turn.question });
    messages.push({ role: "assistant", content: turn.answer });
  }
  messages.push({
    role: "user",
    content: `Sources:\n\n${input.chunks.map(renderChunk).join("\n\n")}\n\nQuestion: ${input.question}`,
  });
  return messages;
};

export const JUDGE_SYSTEM_PROMPT =
  "You check whether a source excerpt supports a claim. Reply with one word: SUPPORTED if the excerpt supports the claim, UNSUPPORTED if it does not. Write nothing else.";

export const buildJudgeMessages = (claim: string, chunkText: string): ChatMessage[] => [
  { role: "system", content: JUDGE_SYSTEM_PROMPT },
  { role: "user", content: `Claim:\n${claim}\n\nExcerpt:\n${chunkText}` },
];

export type JudgeVerdict = "supported" | "unsupported" | "not-verified";

/**
 * The first word decides, any case, after optional whitespace and quote or emphasis marks, and
 * followed by end of text or a non-letter (R7, spec 011). Anything else counts as not verified;
 * the judge records that as reason `parse`.
 */
export const parseJudgeVerdict = (reply: string): JudgeVerdict => {
  const m = /^[\s"'`*_]*(unsupported|supported)(?![a-z])/i.exec(reply);
  if (!m) return "not-verified";
  return (m[1] as string).toLowerCase() === "supported" ? "supported" : "unsupported";
};
