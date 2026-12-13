// OpenAI-compatible chat-completions adapter (research R1, ADR-0006): plain `fetch`, no vendor
// SDK. It never logs or returns the credential, and never logs prompt or reply text.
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
import { parseSse } from "./sse.js";

export interface OpenAiLlmOptions {
  /** Gateway base URL, for example `https://llm.example.internal/v1`. */
  readonly baseUrl: string;
  /** The key, or a function that reads it at the moment of use (a rotated key needs no restart). */
  readonly apiKey?: string | (() => string | undefined) | undefined;
  /** Default model, used when a request names none (spec 122: the router names one per call). */
  readonly model?: string | undefined;
  /** Caps every request at this many ms from its start, inside the request's own deadline. */
  readonly timeoutMs?: number | undefined;
  /** Level-3 judge model. Defaults to the answering model. */
  readonly judgeModel?: string | undefined;
  /** Injectable for tests. Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
  /**
   * Opt in to function calling (ADR-0023): `capabilities().toolCalling` is true and
   * `completeWithTools` exists. Default false: the adapter is then exactly the plain one.
   */
  readonly toolCalling?: boolean | undefined;
}

const CAPABILITIES: LlmCapabilities = { streaming: true, nativeCitations: false };
const TOOL_CAPABILITIES: LlmCapabilities = { ...CAPABILITIES, toolCalling: true };

/** The adapter's concrete type: the core port plus a readiness probe (not part of the port). */
export type OpenAiLlm = LlmProviderPort & {
  /** `GET <base>/models`. Resolves when the gateway answers OK; throws a `PortError` otherwise. */
  probe(deadline: Date): Promise<void>;
};

const refused = (status: number) =>
  new PortError("Forbidden", `model gateway refused the credentials (status ${status})`);

const isAbort = (err: unknown): boolean =>
  err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");

export const createOpenAiLlm = (options: OpenAiLlmOptions): OpenAiLlm => {
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");
  const endpoint = `${base}/chat/completions`;

  const modelFor = (req: { readonly purpose?: string; readonly model?: string }): string => {
    const m =
      req.model ??
      (req.purpose === "judge" ? (options.judgeModel ?? options.model) : options.model);
    if (m === undefined || m === "") throw new PortError("Invalid", "no model is named");
    return m;
  };

  const headers = (): Record<string, string> => {
    const key = typeof options.apiKey === "function" ? options.apiKey() : options.apiKey;
    return {
      "content-type": "application/json",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    };
  };

  /** Aborts when the request deadline passes. `expired()` tells a deadline abort from other failures. */
  const startDeadline = (req: { readonly deadline: Date }) => {
    const controller = new AbortController();
    const left = req.deadline.getTime() - Date.now();
    const ms = options.timeoutMs === undefined ? left : Math.min(left, options.timeoutMs);
    let fired = ms <= 0;
    if (fired) controller.abort();
    const timer = fired
      ? undefined
      : setTimeout(() => {
          fired = true;
          controller.abort();
        }, ms);
    return {
      signal: controller.signal,
      expired: () => fired,
      stop: () => {
        if (timer) clearTimeout(timer);
      },
    };
  };

  const deadlineError = () => new PortError("Unreachable", "model request passed its deadline");

  /** POST with at most one retry of a connect failure, only while inside the deadline. */
  const post = (
    req: CompletionRequest,
    stream: boolean,
    d: ReturnType<typeof startDeadline>,
  ): Promise<Response> =>
    postJson(
      {
        model: modelFor(req),
        messages: req.messages,
        max_tokens: req.maxTokens,
        stream,
      },
      d,
    );

  const postJson = async (
    payload: Record<string, unknown>,
    d: ReturnType<typeof startDeadline>,
  ): Promise<Response> => {
    const body = JSON.stringify(payload);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (d.expired()) throw deadlineError();
      try {
        const res = await doFetch(endpoint, {
          method: "POST",
          headers: headers(),
          body,
          signal: d.signal,
        });
        if (!res.ok) {
          await res.body?.cancel().catch(() => undefined);
          if (res.status === 401 || res.status === 403) throw refused(res.status);
          throw new PortError("Unreachable", `model gateway answered status ${res.status}`);
        }
        return res;
      } catch (err) {
        if (err instanceof PortError) throw err;
        if (d.expired() || isAbort(err)) throw deadlineError();
        lastErr = err;
      }
    }
    throw new PortError("Unreachable", "model gateway is unreachable", { cause: lastErr });
  };

  const bodyChunks = (res: Response): AsyncIterable<Uint8Array> => {
    if (!res.body) throw new PortError("Invalid", "model gateway sent no response body");
    return res.body as unknown as AsyncIterable<Uint8Array>;
  };

  const invalid = (what: string, cause?: unknown) =>
    new PortError("Invalid", `model gateway sent ${what}`, cause === undefined ? {} : { cause });

  /** The wire messages of a tool-calling step: the prompt, then each round as the API expects. */
  const toolMessages = (req: ToolCompletionRequest): unknown[] => [
    ...req.messages,
    ...req.rounds.flatMap((round) => [
      {
        role: "assistant",
        content: null,
        tool_calls: round.calls.map((c) => ({
          id: c.id,
          type: "function",
          function: {
            name: c.name,
            // A malformed argument string came back as the raw string: echo it unchanged.
            arguments: typeof c.arguments === "string" ? c.arguments : JSON.stringify(c.arguments),
          },
        })),
      },
      ...round.results.map((r) => ({ role: "tool", tool_call_id: r.callId, content: r.content })),
    ]),
  ];

  const parseCalls = (raw: unknown): ToolCall[] => {
    if (!Array.isArray(raw)) throw invalid("tool calls of the wrong type");
    return raw.map((item, i) => {
      const call = item as {
        id?: unknown;
        function?: { name?: unknown; arguments?: unknown };
      } | null;
      const name = call?.function?.name;
      if (typeof name !== "string" || name === "") throw invalid("a tool call without a name");
      const id = typeof call?.id === "string" && call.id !== "" ? call.id : `call-${i + 1}`;
      const rawArgs = call?.function?.arguments;
      let args: unknown;
      if (typeof rawArgs === "string") {
        try {
          args = rawArgs.trim() === "" ? {} : JSON.parse(rawArgs);
        } catch {
          // Kept raw: the core reports it as invalid arguments to the model.
          args = rawArgs;
        }
      } else {
        args = rawArgs ?? {};
      }
      return { id, name, arguments: args };
    });
  };

  const completeWithTools = async (req: ToolCompletionRequest): Promise<ToolCompletion> => {
    const d = startDeadline(req);
    try {
      const res = await postJson(
        {
          model: modelFor(req),
          messages: toolMessages(req),
          max_tokens: req.maxTokens,
          stream: false,
          tools: req.tools.map((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: t.inputSchema },
          })),
          tool_choice: "auto",
        },
        d,
      );
      let json: unknown;
      try {
        json = await res.json();
      } catch (err) {
        if (d.expired() || isAbort(err)) throw deadlineError();
        throw invalid("a malformed reply", err);
      }
      const choices = (json as { choices?: { message?: { tool_calls?: unknown } }[] } | null)
        ?.choices;
      const first = Array.isArray(choices) ? choices[0] : undefined;
      if (first === undefined || first === null) throw invalid("a reply without a choice");
      const raw = first.message?.tool_calls;
      if (raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0)) {
        return { kind: "done" };
      }
      return { kind: "calls", calls: parseCalls(raw) };
    } finally {
      d.stop();
    }
  };

  return {
    capabilities: () => (options.toolCalling ? TOOL_CAPABILITIES : CAPABILITIES),
    ...(options.toolCalling ? { completeWithTools } : {}),

    async probeTools(req) {
      const d = startDeadline(req);
      try {
        let res: Response;
        try {
          res = await postJson(
            {
              model: modelFor(req),
              messages: [{ role: "user", content: "Call the ping tool." }],
              max_tokens: 64,
              stream: false,
              tools: [
                {
                  type: "function",
                  function: {
                    name: "ping",
                    description: "Replies pong.",
                    parameters: { type: "object", properties: {} },
                  },
                },
              ],
              tool_choice: "auto",
            },
            d,
          );
        } catch (err) {
          // A server that refuses the tools field says so with a 4xx other than a credential
          // refusal: the model has no tool calling. Anything else could not be asked.
          if (
            err instanceof PortError &&
            err.code === "Unreachable" &&
            /status 4\d\d/.test(err.message)
          ) {
            return false;
          }
          throw err;
        }
        let json: unknown;
        try {
          json = await res.json();
        } catch {
          return false;
        }
        const first = (json as { choices?: { message?: { tool_calls?: unknown } }[] } | null)
          ?.choices?.[0];
        const calls = first?.message?.tool_calls;
        return Array.isArray(calls) && calls.length > 0;
      } finally {
        d.stop();
      }
    },

    async probe(deadline) {
      const d = startDeadline({ deadline });
      try {
        if (d.expired()) throw deadlineError();
        let res: Response;
        try {
          res = await doFetch(`${base}/models`, {
            method: "GET",
            headers: headers(),
            signal: d.signal,
          });
        } catch (err) {
          if (d.expired() || isAbort(err)) throw deadlineError();
          throw new PortError("Unreachable", "model gateway is unreachable", { cause: err });
        }
        await res.body?.cancel().catch(() => undefined);
        if (res.status === 401 || res.status === 403) throw refused(res.status);
        if (!res.ok) {
          throw new PortError("Unreachable", `model gateway answered status ${res.status}`);
        }
      } finally {
        d.stop();
      }
    },

    async *stream(req) {
      const d = startDeadline(req);
      try {
        const res = await post(req, true, d);
        let done = false;
        let finished = false;
        let finishReason: string | undefined;
        try {
          for await (const payload of parseSse(bodyChunks(res))) {
            if (payload === "[DONE]") {
              done = true;
              break;
            }
            let json: unknown;
            try {
              json = JSON.parse(payload);
            } catch (err) {
              throw invalid("a malformed stream event", err);
            }
            const obj = json as {
              error?: unknown;
              choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[];
              usage?: unknown;
            };
            if (obj?.error !== undefined) throw invalid("a stream error event");
            if (!Array.isArray(obj?.choices)) {
              // A usage-only chunk (some gateways send one after the finish) is not an error.
              if (obj?.usage !== undefined && obj.usage !== null) continue;
              throw invalid("a stream event without choices");
            }
            const delta = obj.choices[0]?.delta?.content;
            if (typeof delta === "string" && delta !== "") yield delta;
            const reason = obj.choices[0]?.finish_reason;
            if (typeof reason === "string") {
              finished = true;
              finishReason = reason;
            }
          }
        } catch (err) {
          if (err instanceof PortError) throw err;
          if (d.expired() || isAbort(err)) throw deadlineError();
          throw new PortError("Unreachable", "model stream failed", { cause: err });
        }
        // A gateway may close after the finish_reason event without sending [DONE].
        if (!done && !finished) throw invalid("a stream that ended without [DONE]");
        const end: LlmStreamEnd = {
          stopReason:
            finishReason === "length" || finishReason === "max_tokens"
              ? "length"
              : finishReason === "stop" || finishReason === undefined
                ? "stop"
                : "other",
        };
        return end;
      } finally {
        d.stop();
      }
    },

    async complete(req) {
      const d = startDeadline(req);
      try {
        const res = await post(req, false, d);
        let json: unknown;
        try {
          json = await res.json();
        } catch (err) {
          if (d.expired() || isAbort(err)) throw deadlineError();
          throw invalid("a malformed reply", err);
        }
        const choices = (json as { choices?: { message?: { content?: unknown } }[] } | null)
          ?.choices;
        const first = Array.isArray(choices) ? choices[0] : undefined;
        if (first === undefined || first === null) throw invalid("a reply without a choice");
        const content = first.message?.content;
        // A gateway sends null or no content when the token budget ran out: an empty reply.
        if (content === undefined || content === null) return "";
        if (typeof content !== "string") throw invalid("a reply with content of the wrong type");
        return content;
      } finally {
        d.stop();
      }
    },
  };
};
