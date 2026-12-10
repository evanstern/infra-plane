import { PortError } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOpenAiLlm } from "../src/index.js";
import { parseSse } from "../src/sse.js";
import { type Stub, startStub } from "./stub.js";

const msg = (content: string) => [{ role: "user" as const, content }];
const req = (content: string, purpose: "answer" | "judge" = "answer", ms = 5000) => ({
  purpose,
  maxTokens: 64,
  messages: msg(content),
  deadline: new Date(Date.now() + ms),
});
const bytes = (...parts: string[]) =>
  (async function* () {
    for (const p of parts) yield new TextEncoder().encode(p);
  })();
const collect = async (it: AsyncIterable<string>) => {
  const out: string[] = [];
  for await (const x of it) out.push(x);
  return out;
};
const codeOf = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return e instanceof PortError ? e.code : "other";
  }
  return "none";
};

describe("parseSse", () => {
  it("handles CRLF, split chunks, comments, multi-line data and a missing final blank line", async () => {
    const out = await collect(
      parseSse(bytes("data: a\r\n\r\n: c\r\ndata: b", "1\r\ndata: b2\r\n\r\nda", "ta: z\r\n")),
    );
    expect(out).toEqual(["a", "b1\nb2", "z"]);
  });

  it("handles a CR line ending split from its LF", async () => {
    expect(await collect(parseSse(bytes("data: a\r", "\n\r", "\ndata: b\n\n")))).toEqual([
      "a",
      "b",
    ]);
  });

  it("decodes a multi-byte character split across chunks", async () => {
    const all = new TextEncoder().encode("data: é\n\n");
    const body = (async function* () {
      yield all.slice(0, 7);
      yield all.slice(7);
    })();
    expect(await collect(parseSse(body))).toEqual(["é"]);
  });
});

describe("openai adapter", () => {
  let stub: Stub;
  beforeAll(async () => {
    stub = await startStub();
  });
  afterAll(() => stub.close());

  const make = (extra: Partial<Parameters<typeof createOpenAiLlm>[0]> = {}) =>
    createOpenAiLlm({
      baseUrl: `${stub.baseUrl}/`,
      apiKey: "test-key",
      model: "model-a",
      ...extra,
    });

  it("declares streaming and no native citations", () => {
    expect(make().capabilities()).toEqual({ streaming: true, nativeCitations: false });
  });

  it("sends the bearer key, the answering model and stream flags; omits auth without a key", async () => {
    stub.seen.length = 0;
    await collect(make().stream(req("NORMAL")));
    await make({ apiKey: undefined }).complete(req("NORMAL"));
    expect(stub.seen[0]?.headers.authorization).toBe("Bearer test-key");
    expect(stub.seen[0]?.body).toMatchObject({ model: "model-a", stream: true, max_tokens: 64 });
    expect(stub.seen[1]?.headers.authorization).toBeUndefined();
    expect(stub.seen[1]?.body.stream).toBe(false);
  });

  it("maps the judge purpose to the judge model, defaulting to the answering model", async () => {
    stub.seen.length = 0;
    await make({ judgeModel: "judge-m" }).complete(req("NORMAL", "judge"));
    await make().complete(req("NORMAL", "judge"));
    expect(stub.seen.map((s) => s.body.model)).toEqual(["judge-m", "model-a"]);
  });

  it("maps a non-2xx status to Unreachable without leaking the body", async () => {
    const err = await make()
      .complete(req("ERROR"))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Unreachable");
    expect((err as PortError).message).not.toContain("synthetic failure");
    expect(await codeOf(() => collect(make().stream(req("ERROR"))))).toBe("Unreachable");
  });

  it("maps a refused connection to Unreachable", async () => {
    const dead = createOpenAiLlm({ baseUrl: "http://127.0.0.1:1/v1", model: "m" });
    expect(await codeOf(() => dead.complete(req("NORMAL")))).toBe("Unreachable");
  });

  it("maps a malformed stream event and a reply without content to Invalid", async () => {
    expect(await codeOf(() => collect(make().stream(req("MALFORMED"))))).toBe("Invalid");
    expect(await codeOf(() => make().complete(req("TRUNC")))).toBe("Invalid");
  });

  const chunk = (delta: string, finish: string | null = null) =>
    `data: {"id":"c","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":${delta ? `{"content":"${delta}"}` : "{}"},"finish_reason":${finish === null ? "null" : `"${finish}"`}}]}\\n\\n`;
  const usage = `data: {"id":"c","choices":[],"usage":{"prompt_tokens":2,"completion_tokens":1,"total_tokens":3}}\\n\\n`;

  it("accepts a stream that ends on finish_reason without [DONE]", async () => {
    const body =
      chunk("Hel") +
      chunk("lo") +
      chunk("", "stop").replace("}]}", `}],"usage":{"total_tokens":3}}`);
    expect((await collect(make().stream(req(`SSE:${body}`)))).join("")).toBe("Hello");
  });

  it("still rejects a stream that closes with neither [DONE] nor finish_reason", async () => {
    expect(await codeOf(() => collect(make().stream(req(`SSE:${chunk("Hel")}`))))).toBe("Invalid");
  });

  it("accepts a usage-only chunk after finish_reason, then [DONE]", async () => {
    const body = `${chunk("Hi")}${chunk("", "length")}${usage}data: [DONE]\\n\\n`;
    expect((await collect(make().stream(req(`SSE:${body}`)))).join("")).toBe("Hi");
  });

  const drainEnd = async (g: AsyncGenerator<string, { stopReason: string }, void>) => {
    for (;;) {
      const step = await g.next();
      if (step.done) return step.value;
    }
  };

  it("returns stopReason length for finish_reason length", async () => {
    const body = `${chunk("Hi")}${chunk("", "length")}data: [DONE]\\n\\n`;
    expect(await drainEnd(make().stream(req(`SSE:${body}`)))).toEqual({ stopReason: "length" });
  });

  it("returns stopReason length for finish_reason max_tokens", async () => {
    const body = `${chunk("Hi")}${chunk("", "max_tokens")}data: [DONE]\\n\\n`;
    expect(await drainEnd(make().stream(req(`SSE:${body}`)))).toEqual({ stopReason: "length" });
  });

  it.each([
    ["null content", '{"choices":[{"message":{"role":"assistant","content":null}}]}'],
    ["missing content", '{"choices":[{"message":{"role":"assistant"}}]}'],
    ["empty content", '{"choices":[{"message":{"role":"assistant","content":""}}]}'],
  ])("complete resolves an empty string for %s", async (_name, json) => {
    expect(await make().complete(req(`JSON:${json}`, "judge"))).toBe("");
  });

  it("complete still raises Invalid for no choice, or content of another type", async () => {
    expect(await codeOf(() => make().complete(req('JSON:{"choices":[]}', "judge")))).toBe(
      "Invalid",
    );
    expect(await codeOf(() => make().complete(req("JSON:{}", "judge")))).toBe("Invalid");
    expect(
      await codeOf(() =>
        make().complete(req('JSON:{"choices":[{"message":{"content":{"a":1}}}]}', "judge")),
      ),
    ).toBe("Invalid");
  });

  it("returns stopReason stop for finish_reason stop, with or without [DONE]", async () => {
    const withDone = `${chunk("Hi")}${chunk("", "stop")}data: [DONE]\\n\\n`;
    expect(await drainEnd(make().stream(req(`SSE:${withDone}`)))).toEqual({ stopReason: "stop" });
    const without = `${chunk("Hi")}${chunk("", "stop")}`;
    expect(await drainEnd(make().stream(req(`SSE:${without}`)))).toEqual({ stopReason: "stop" });
  });

  it("returns stopReason other for an unrecognised finish_reason", async () => {
    const body = `${chunk("Hi")}${chunk("", "content_filter")}data: [DONE]\\n\\n`;
    expect(await drainEnd(make().stream(req(`SSE:${body}`)))).toEqual({ stopReason: "other" });
  });

  it("raises Unreachable at once for a deadline already passed", async () => {
    expect(await codeOf(() => make().complete(req("NORMAL", "answer", -1)))).toBe("Unreachable");
  });

  it("bounds a stalled non-streamed call by the deadline", async () => {
    const r = req("STALL", "answer", 100);
    expect(await codeOf(() => make().complete(r))).toBe("Unreachable");
    expect(Date.now() - r.deadline.getTime()).toBeLessThan(500);
  });
});

// Opt-in real run: IP_TEST_LLM_URL, IP_TEST_LLM_MODEL, optional IP_TEST_LLM_API_KEY.
const realUrl = process.env.IP_TEST_LLM_URL;
const realModel = process.env.IP_TEST_LLM_MODEL;
describe.skipIf(!realUrl || !realModel)("openai adapter against a real gateway", () => {
  it("streams and completes a short reply", async () => {
    const llm = createOpenAiLlm({
      baseUrl: realUrl as string,
      apiKey: process.env.IP_TEST_LLM_API_KEY,
      model: realModel as string,
    });
    const r = {
      purpose: "answer" as const,
      maxTokens: 32,
      messages: [{ role: "user" as const, content: "Reply with the single word: ok" }],
      deadline: new Date(Date.now() + 60_000),
    };
    expect((await collect(llm.stream(r))).join("").length).toBeGreaterThan(0);
    expect((await llm.complete(r)).length).toBeGreaterThan(0);
  });
});

describe("openai adapter auth refusals and probe", () => {
  const stubFetch = (status: number, calls: { url: string; auth: string | null }[] = []) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        auth: new Headers(init?.headers).get("authorization"),
      });
      return new Response(status === 200 ? "{}" : "nope", { status });
    }) as typeof fetch;
  const make = (fetchFn: typeof fetch) =>
    createOpenAiLlm({
      baseUrl: "https://llm.example.internal/v1/",
      apiKey: "test-key",
      model: "m",
      fetch: fetchFn,
    });
  const refusal = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      return e instanceof PortError ? e : new Error("not a PortError");
    }
    return undefined;
  };

  it.each([401, 403])(
    "maps %i to Forbidden without retry, on complete and stream",
    async (status) => {
      const calls: { url: string; auth: string | null }[] = [];
      const llm = make(stubFetch(status, calls));
      const e1 = await refusal(() => llm.complete(req("hi")));
      expect(e1).toBeInstanceOf(PortError);
      expect((e1 as PortError).code).toBe("Forbidden");
      expect(e1?.message).toContain(String(status));
      expect(e1?.message).toContain("credentials");
      expect(calls).toHaveLength(1);
      const e2 = await refusal(() => collect(llm.stream(req("hi"))));
      expect((e2 as PortError).code).toBe("Forbidden");
      expect(calls).toHaveLength(2);
    },
  );

  it("keeps other statuses Unreachable", async () => {
    for (const status of [404, 429, 500, 502]) {
      expect(await codeOf(() => make(stubFetch(status)).complete(req("hi")))).toBe("Unreachable");
    }
  });

  it("probe calls GET <base>/models with the bearer key and resolves on 200", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    await make(stubFetch(200, calls)).probe(new Date(Date.now() + 2000));
    expect(calls).toEqual([
      { url: "https://llm.example.internal/v1/models", auth: "Bearer test-key" },
    ]);
  });

  it("probe maps 401 and 403 to Forbidden, other failures to Unreachable", async () => {
    const at = () => new Date(Date.now() + 2000);
    expect(await codeOf(() => make(stubFetch(401)).probe(at()))).toBe("Forbidden");
    expect(await codeOf(() => make(stubFetch(403)).probe(at()))).toBe("Forbidden");
    expect(await codeOf(() => make(stubFetch(500)).probe(at()))).toBe("Unreachable");
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await codeOf(() => make(down).probe(at()))).toBe("Unreachable");
  });

  it("probe ends at its deadline when the gateway hangs", async () => {
    const hang = ((_u: unknown, init?: RequestInit) =>
      new Promise((_r, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError")));
      })) as typeof fetch;
    const t0 = Date.now();
    expect(await codeOf(() => make(hang).probe(new Date(Date.now() + 100)))).toBe("Unreachable");
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});
