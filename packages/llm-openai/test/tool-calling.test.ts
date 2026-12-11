// Tool calling (spec 038, FR-001, FR-002): the adapter's opt-in `completeWithTools` against
// recorded chat-completions response shapes, through the injectable fetch.
import { PortError, type ToolCompletionRequest } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createOpenAiLlm } from "../src/index.js";

interface Sent {
  readonly url: string;
  readonly headers: Record<string, string>;
  // biome-ignore lint/suspicious/noExplicitAny: a parsed request body
  readonly body: any;
}

const reply = (json: unknown, status = 200): Response =>
  new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });

const fake = (respond: () => Response | Promise<Response>) => {
  const sent: Sent[] = [];
  const f = (async (url: string, init: RequestInit) => {
    sent.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(String(init.body)),
    });
    return respond();
  }) as unknown as typeof fetch;
  return { f, sent };
};

const make = (f: typeof fetch, toolCalling = true) =>
  createOpenAiLlm({
    baseUrl: "https://llm.example.internal/v1/",
    apiKey: "test-key",
    model: "model-a",
    toolCalling,
    fetch: f,
  });

const toolReq = (over: Partial<ToolCompletionRequest> = {}): ToolCompletionRequest => ({
  messages: [{ role: "user", content: "which vm?" }],
  tools: [
    {
      name: "get_vm",
      description: "Read one VM.",
      inputSchema: { type: "object", properties: { vmid: { type: "integer" } } },
    },
  ],
  rounds: [],
  maxTokens: 64,
  deadline: new Date(Date.now() + 5000),
  ...over,
});

const callsReply = (toolCalls: unknown[]) => ({
  id: "chatcmpl-1",
  object: "chat.completion",
  choices: [
    {
      index: 0,
      finish_reason: "tool_calls",
      message: { role: "assistant", content: null, tool_calls: toolCalls },
    },
  ],
});
const fnCall = (id: string, name: string, args: string) => ({
  id,
  type: "function",
  function: { name, arguments: args },
});

describe("openai adapter, tool calling", () => {
  it("is off by default: the plain capabilities and no completeWithTools", () => {
    const { f } = fake(() => reply({}));
    const llm = make(f, false);
    expect(llm.capabilities()).toEqual({ streaming: true, nativeCitations: false });
    expect(llm.completeWithTools).toBeUndefined();
    const plain = createOpenAiLlm({ baseUrl: "https://llm.example.internal/v1", model: "m" });
    expect(plain.capabilities()).toEqual({ streaming: true, nativeCitations: false });
    expect(plain.completeWithTools).toBeUndefined();
  });

  it("when enabled, declares toolCalling and offers completeWithTools", () => {
    const { f } = fake(() => reply({}));
    const llm = make(f);
    expect(llm.capabilities()).toEqual({
      streaming: true,
      nativeCitations: false,
      toolCalling: true,
    });
    expect(typeof llm.completeWithTools).toBe("function");
  });

  it("sends the tools, tool_choice auto and no streaming, with the bearer key", async () => {
    const { f, sent } = fake(() => reply({ choices: [{ message: { content: "ok" } }] }));
    await make(f).completeWithTools?.(toolReq());
    expect(sent[0]?.url).toBe("https://llm.example.internal/v1/chat/completions");
    expect(sent[0]?.headers.authorization).toBe("Bearer test-key");
    expect(sent[0]?.body).toMatchObject({
      model: "model-a",
      stream: false,
      max_tokens: 64,
      tool_choice: "auto",
      messages: [{ role: "user", content: "which vm?" }],
      tools: [
        {
          type: "function",
          function: {
            name: "get_vm",
            description: "Read one VM.",
            parameters: { type: "object", properties: { vmid: { type: "integer" } } },
          },
        },
      ],
    });
  });

  it("parses tool_calls into calls, with the arguments string decoded", async () => {
    const { f } = fake(() =>
      reply(
        callsReply([fnCall("call_a", "get_vm", '{"vmid":101}'), fnCall("call_b", "list_vms", "")]),
      ),
    );
    expect(await make(f).completeWithTools?.(toolReq())).toEqual({
      kind: "calls",
      calls: [
        { id: "call_a", name: "get_vm", arguments: { vmid: 101 } },
        { id: "call_b", name: "list_vms", arguments: {} },
      ],
    });
  });

  it("keeps a malformed arguments string raw, so the core reports it as invalid", async () => {
    const { f } = fake(() => reply(callsReply([fnCall("call_a", "get_vm", "{not json")])));
    expect(await make(f).completeWithTools?.(toolReq())).toEqual({
      kind: "calls",
      calls: [{ id: "call_a", name: "get_vm", arguments: "{not json" }],
    });
  });

  it("answers done when the reply has no tool_calls, or an empty list", async () => {
    for (const message of [
      { role: "assistant", content: "I have enough." },
      { role: "assistant", content: null, tool_calls: [] },
    ]) {
      const { f } = fake(() => reply({ choices: [{ index: 0, finish_reason: "stop", message }] }));
      expect(await make(f).completeWithTools?.(toolReq())).toEqual({ kind: "done" });
    }
  });

  it("replays earlier rounds as assistant tool_calls and tool messages", async () => {
    const { f, sent } = fake(() => reply({ choices: [{ message: { content: "ok" } }] }));
    await make(f).completeWithTools?.(
      toolReq({
        rounds: [
          {
            calls: [
              { id: "call_a", name: "get_vm", arguments: { vmid: 101 } },
              { id: "call_b", name: "get_vm", arguments: "{not json" },
            ],
            results: [
              { callId: "call_a", name: "get_vm", ok: true, content: "vm 101 is running" },
              { callId: "call_b", name: "get_vm", ok: false, content: "invalid arguments" },
            ],
          },
        ],
      }),
    );
    expect(sent[0]?.body.messages).toEqual([
      { role: "user", content: "which vm?" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_a",
            type: "function",
            function: { name: "get_vm", arguments: '{"vmid":101}' },
          },
          { id: "call_b", type: "function", function: { name: "get_vm", arguments: "{not json" } },
        ],
      },
      { role: "tool", tool_call_id: "call_a", content: "vm 101 is running" },
      { role: "tool", tool_call_id: "call_b", content: "invalid arguments" },
    ]);
  });

  const codeOf = async (fn: () => Promise<unknown> | undefined) => {
    try {
      await fn();
    } catch (e) {
      return e instanceof PortError ? e.code : "other";
    }
    return "none";
  };

  it("maps errors like complete(): status, refusal, malformed body, no choice, deadline", async () => {
    const status = (n: number) => make(fake(() => reply({ error: { message: "x" } }, n)).f);
    expect(await codeOf(() => status(500).completeWithTools?.(toolReq()))).toBe("Unreachable");
    expect(await codeOf(() => status(401).completeWithTools?.(toolReq()))).toBe("Forbidden");
    const bad = make(fake(() => new Response("not json", { status: 200 })).f);
    expect(await codeOf(() => bad.completeWithTools?.(toolReq()))).toBe("Invalid");
    const none = make(fake(() => reply({ choices: [] })).f);
    expect(await codeOf(() => none.completeWithTools?.(toolReq()))).toBe("Invalid");
    const nameless = make(fake(() => reply(callsReply([{ id: "x", function: {} }]))).f);
    expect(await codeOf(() => nameless.completeWithTools?.(toolReq()))).toBe("Invalid");
    const late = make(fake(() => reply({})).f);
    expect(
      await codeOf(() => late.completeWithTools?.(toolReq({ deadline: new Date(Date.now() - 1) }))),
    ).toBe("Unreachable");
  });

  it("aborts a stalled request at the deadline", async () => {
    const stall = (async (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
        );
      })) as unknown as typeof fetch;
    const llm = make(stall);
    expect(
      await codeOf(() => llm.completeWithTools?.(toolReq({ deadline: new Date(Date.now() + 30) }))),
    ).toBe("Unreachable");
  });
});
