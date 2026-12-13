import {
  type CompletionRequest,
  type LlmCapabilities,
  type LlmProviderPort,
  type LlmStreamEnd,
  PortError,
  type ToolCall,
  type ToolCompletion,
  type ToolCompletionRequest,
} from "@infra-plane/core";

/** One scripted reply. The first entry whose `match` appears in the prompt wins. */
export interface FakeReply {
  /** Substring or pattern tested against every message, joined with newlines. */
  readonly match: string | RegExp;
  /** Text deltas, yielded in order. For a judge call the joined text is the reply. */
  readonly deltas?: readonly string[];
  /** Delay before each delta, in ms. Overrides the fake-wide default. */
  readonly delayMs?: number;
  /** End the stream after the deltas without the end-of-stream signal (PortError Invalid). */
  readonly truncate?: boolean;
  /** How the stream ends. Default "stop"; "length" models a model that hit the token limit. */
  readonly stopReason?: LlmStreamEnd["stopReason"];
  /** Fail before any delta with this PortError code. */
  readonly fail?: "Unreachable" | "Invalid";
  /** Stall forever (until the deadline), before any delta. */
  readonly stall?: boolean;
}

/** One scripted tool call; the fake numbers the ids. */
export interface FakeToolCall {
  readonly name: string;
  readonly arguments: unknown;
}

export interface FakeLlmOptions {
  /**
   * Scripted tool calling: batch i is the reply to the i-th `completeWithTools` call, and every
   * call after the last batch answers "done". Giving a script turns `toolCalling` on.
   */
  readonly toolScript?: readonly (readonly FakeToolCall[])[];
  /** Overrides the `toolCalling` capability (default: true exactly when `toolScript` is given). */
  readonly toolCalling?: boolean;
  /** Scripted replies for purpose "answer". */
  readonly answers?: readonly FakeReply[];
  /** Scripted verdicts for purpose "judge". */
  readonly judge?: readonly FakeReply[];
  /** Used when no entry matches an answer call. Default: one delta, "I do not know." */
  readonly fallbackAnswer?: readonly string[];
  /** Default judge reply when no entry matches. Default: "supported". */
  readonly fallbackJudge?: string;
  readonly delayMs?: number;
  readonly nativeCitations?: boolean;
  /** Clock the deadline is compared with. Default: wall time. Pass the clock the callers use. */
  readonly clock?: () => Date;
}

export interface FakeLlm extends LlmProviderPort {
  /** Every request seen, in order. Tests read it; the port never exposes it. */
  readonly calls: readonly CompletionRequest[];
  /** Every tool-calling request seen, in order. */
  readonly toolRequests: readonly ToolCompletionRequest[];
  script(reply: FakeReply, purpose?: "answer" | "judge"): void;
}

const promptOf = (req: CompletionRequest): string => req.messages.map((m) => m.content).join("\n");

const matches = (m: string | RegExp, prompt: string): boolean =>
  typeof m === "string" ? prompt.includes(m) : m.test(prompt);

/** Sleeps `ms`, or throws Unreachable the moment the deadline passes. */
const sleepUntil = (ms: number, deadline: Date, now: () => Date): Promise<void> =>
  new Promise((resolve, reject) => {
    const remaining = deadline.getTime() - now().getTime();
    if (remaining <= 0) {
      reject(new PortError("Unreachable", "deadline passed"));
      return;
    }
    if (ms < remaining) {
      setTimeout(resolve, ms);
      return;
    }
    setTimeout(() => reject(new PortError("Unreachable", "deadline passed")), remaining);
  });

export const createFakeLlm = (options: FakeLlmOptions = {}): FakeLlm => {
  const now = options.clock ?? (() => new Date());
  const answers = [...(options.answers ?? [])];
  const judge = [...(options.judge ?? [])];
  const calls: CompletionRequest[] = [];
  const toolRequests: ToolCompletionRequest[] = [];
  const toolCalling = options.toolCalling ?? options.toolScript !== undefined;
  const capabilities: LlmCapabilities = {
    streaming: true,
    nativeCitations: options.nativeCitations ?? false,
    toolCalling,
  };

  const pick = (req: CompletionRequest): FakeReply => {
    const prompt = promptOf(req);
    const list = req.purpose === "judge" ? judge : answers;
    const hit = list.find((r) => matches(r.match, prompt));
    if (hit) return hit;
    return req.purpose === "judge"
      ? { match: "", deltas: [options.fallbackJudge ?? "supported"] }
      : { match: "", deltas: options.fallbackAnswer ?? ["I do not know."] };
  };

  async function* run(req: CompletionRequest): AsyncGenerator<string, LlmStreamEnd, void> {
    calls.push(req);
    const reply = pick(req);
    if (reply.fail) throw new PortError(reply.fail, "scripted failure");
    if (reply.stall) {
      await sleepUntil(Number.MAX_SAFE_INTEGER, req.deadline, now);
    }
    const delay = reply.delayMs ?? options.delayMs ?? 0;
    for (const delta of reply.deltas ?? []) {
      await sleepUntil(delay, req.deadline, now);
      yield delta;
    }
    if (reply.truncate) throw new PortError("Invalid", "stream ended without end-of-stream");
    return { stopReason: reply.stopReason ?? "stop" };
  }

  /** Present only when `toolCalling` is true, as the port requires. */
  const completeWithTools = async (req: ToolCompletionRequest): Promise<ToolCompletion> => {
    const step = toolRequests.length;
    toolRequests.push(req);
    if (req.deadline.getTime() <= now().getTime())
      throw new PortError("Unreachable", "deadline passed");
    const batch = options.toolScript?.[step];
    if (!batch || batch.length === 0) return { kind: "done" };
    const calls: ToolCall[] = batch.map((c, i) => ({
      id: `call-${step + 1}-${i + 1}`,
      name: c.name,
      arguments: c.arguments,
    }));
    return { kind: "calls", calls };
  };

  return {
    calls,
    toolRequests,
    ...(toolCalling ? { completeWithTools } : {}),
    script(reply, purpose = "answer") {
      (purpose === "judge" ? judge : answers).unshift(reply);
    },
    capabilities: () => capabilities,
    probeTools: async () => toolCalling,
    stream: (req) => run(req),
    async complete(req) {
      let out = "";
      for await (const d of run(req)) out += d;
      return out;
    },
  };
};
