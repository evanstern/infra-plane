// Spec 122: the model named per request, a key read at the moment of use, and the tool probe.
import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createOpenAiLlm } from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: a parsed request body
type Body = any;

const fake = (respond: (body: Body) => Response) => {
  const sent: { headers: Record<string, string>; body: Body }[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push({ headers: init.headers as Record<string, string>, body });
    return respond(body);
  }) as unknown as typeof fetch;
  return { f, sent };
};

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
const text = (content: string) => json({ choices: [{ message: { content } }] });
const deadline = () => new Date(Date.now() + 5000);

describe("per-request model", () => {
  it("a request's model wins over the adapter default", async () => {
    const { f, sent } = fake(() => text("ok"));
    const llm = createOpenAiLlm({ baseUrl: "http://127.0.0.1:1/v1", model: "dflt", fetch: f });
    await llm.complete({
      purpose: "draft",
      model: "tiny",
      messages: [{ role: "user", content: "x" }],
      maxTokens: 5,
      deadline: deadline(),
    });
    expect(sent[0]?.body.model).toBe("tiny");
  });

  it("fails as invalid when no model is named anywhere", async () => {
    const { f } = fake(() => text("ok"));
    const llm = createOpenAiLlm({ baseUrl: "http://127.0.0.1:1/v1", fetch: f });
    await expect(
      llm.complete({
        purpose: "answer",
        messages: [{ role: "user", content: "x" }],
        maxTokens: 5,
        deadline: deadline(),
      }),
    ).rejects.toMatchObject({ code: "Invalid" });
  });

  it("reads a key function on every call", async () => {
    let key = "k1";
    const { f, sent } = fake(() => text("ok"));
    const llm = createOpenAiLlm({
      baseUrl: "http://127.0.0.1:1/v1",
      model: "m",
      apiKey: () => key,
      fetch: f,
    });
    const r = () =>
      llm.complete({
        purpose: "answer",
        messages: [{ role: "user", content: "x" }],
        maxTokens: 5,
        deadline: deadline(),
      });
    await r();
    key = "k2";
    await r();
    expect(sent.map((s) => s.headers.authorization)).toEqual(["Bearer k1", "Bearer k2"]);
  });
});

describe("probeTools", () => {
  const make = (f: typeof fetch) =>
    createOpenAiLlm({ baseUrl: "http://127.0.0.1:1/v1", model: "m", fetch: f });

  it("is true when the model asks for the tool", async () => {
    const { f, sent } = fake(() =>
      json({
        choices: [
          {
            message: {
              tool_calls: [
                { id: "1", type: "function", function: { name: "ping", arguments: "{}" } },
              ],
            },
          },
        ],
      }),
    );
    expect(await make(f).probeTools?.({ model: "m2", deadline: deadline() })).toBe(true);
    expect(sent[0]?.body.model).toBe("m2");
    expect(sent[0]?.body.tools).toHaveLength(1);
  });

  it("is false when the model answers without a call", async () => {
    const { f } = fake(() => text("pong"));
    expect(await make(f).probeTools?.({ deadline: deadline() })).toBe(false);
  });

  it("is false when the server refuses the tools field", async () => {
    const { f } = fake(() => json({ error: "no tools" }, 400));
    expect(await make(f).probeTools?.({ deadline: deadline() })).toBe(false);
  });

  it("throws when the server cannot be asked", async () => {
    const { f } = fake(() => json({}, 401));
    await expect(make(f).probeTools?.({ deadline: deadline() })).rejects.toBeInstanceOf(PortError);
    const { f: g } = fake(() => json({}, 503));
    const refused = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(make(refused).probeTools?.({ deadline: deadline() })).rejects.toBeInstanceOf(
      PortError,
    );
    // A 5xx is an outage, not an answer about tools.
    await expect(make(g).probeTools?.({ deadline: deadline() })).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});
