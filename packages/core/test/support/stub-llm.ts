// In-test LlmProviderPort. Core tests cannot import the llm-fake package.
import { PortError } from "../../src/ports/errors.js";
import type {
  ChatMessage,
  CompletionRequest,
  LlmProviderPort,
  LlmStreamEnd,
} from "../../src/ports/llm-provider.js";

export interface StubLlmOptions {
  /** Deltas for an answer call. Receives the request messages. */
  answer?: (messages: readonly ChatMessage[]) => readonly string[];
  /** Throw this after the deltas of an answer, to model a broken stream. */
  failAfter?: "Unreachable" | "Invalid";
  /** Throw before any delta. */
  failAnswer?: "Unreachable" | "Invalid" | "Forbidden";
  /** Reply of a judge call. Receives the user message (claim and excerpt). */
  judge?: (prompt: string) => string | Promise<string>;
  deltaDelayMs?: number;
  /** How an answer stream ends. Default "stop". */
  stopReason?: LlmStreamEnd["stopReason"];
}

export interface StubLlm extends LlmProviderPort {
  readonly calls: CompletionRequest[];
  /** Judge calls in flight now, and the most seen at once. */
  readonly judgeActive: { now: number; max: number };
}

export const createStubLlm = (opts: StubLlmOptions = {}): StubLlm => {
  const calls: CompletionRequest[] = [];
  const judgeActive = { now: 0, max: 0 };
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());
  // Rejects at the deadline, as a real adapter does, while the caller waits on `p`.
  const bounded = <T>(p: Promise<T>, deadline: Date): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(
        () => reject(new PortError("Unreachable", "deadline passed")),
        Math.max(0, deadline.getTime() - Date.now()),
      );
      t.unref();
      p.then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e: unknown) => {
          clearTimeout(t);
          reject(e);
        },
      );
    });

  async function* stream(req: CompletionRequest): AsyncGenerator<string, LlmStreamEnd, void> {
    calls.push(req);
    if (opts.failAnswer) throw new PortError(opts.failAnswer, "scripted");
    for (const d of opts.answer?.(req.messages) ?? ["NO_SUPPORTED_ANSWER"]) {
      if (opts.deltaDelayMs) await sleep(opts.deltaDelayMs);
      yield d;
    }
    if (opts.failAfter) throw new PortError(opts.failAfter, "scripted");
    return { stopReason: opts.stopReason ?? "stop" };
  }

  return {
    calls,
    judgeActive,
    capabilities: () => ({ streaming: true, nativeCitations: false }),
    stream,
    async complete(req) {
      calls.push(req);
      judgeActive.now++;
      judgeActive.max = Math.max(judgeActive.max, judgeActive.now);
      try {
        const user = req.messages.find((m) => m.role === "user")?.content ?? "";
        return await bounded(
          Promise.resolve(opts.judge ? opts.judge(user) : "SUPPORTED"),
          req.deadline,
        );
      } finally {
        judgeActive.now--;
      }
    },
  };
};
