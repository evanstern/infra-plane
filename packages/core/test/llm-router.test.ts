import { describe, expect, it } from "vitest";
import {
  type CompletionRequest,
  createLlmRouter,
  type LlmProviderPort,
  type LlmPurpose,
  type ModelDirectory,
  NotLocalAddressError,
  type ResolvedRole,
} from "../src/index.js";

const stub = (name: string, seen: string[]): LlmProviderPort => ({
  capabilities: () => ({ streaming: true, nativeCitations: false }),
  async *stream(req) {
    seen.push(`${name}:stream:${req.purpose}:${req.model}`);
    yield "a";
    yield "b";
    return { stopReason: "stop" as const };
  },
  async complete(req) {
    seen.push(`${name}:complete:${req.purpose}:${req.model}`);
    return "ok";
  },
  async completeWithTools(req) {
    seen.push(`${name}:tools:${req.model}`);
    return { kind: "done" as const };
  },
});

const req = (purpose: LlmPurpose): CompletionRequest => ({
  purpose,
  messages: [{ role: "user", content: "hi" }],
  maxTokens: 10,
  deadline: new Date("2030-01-01T00:00:00Z"),
});

const directory = (
  roles: Partial<Record<LlmPurpose, ResolvedRole>>,
  refuse: string[] = [],
): ModelDirectory => ({
  resolve: (role) => roles[role] ?? roles.answer ?? null,
  allow: async (p) => {
    if (refuse.includes(p)) throw new NotLocalAddressError();
  },
});

const role = (
  r: LlmPurpose,
  provider: string,
  model: string,
  adapter: LlmProviderPort,
  toolCalling = false,
): ResolvedRole => ({ role: r, provider, model, adapter, toolCalling });

describe("llm router", () => {
  it("sends each role to its provider with that role's model", async () => {
    const seen: string[] = [];
    const a = stub("a", seen);
    const b = stub("b", seen);
    const router = createLlmRouter(
      directory({
        answer: role("answer", "a", "big", a),
        judge: role("judge", "b", "small", b),
        draft: role("draft", "b", "tiny", b),
        tools: role("tools", "a", "big", a, true),
      }),
    );
    await router.complete(req("judge"));
    await router.complete(req("draft"));
    let text = "";
    for await (const d of router.stream(req("answer"))) text += d;
    await router.completeWithTools?.({
      messages: [],
      tools: [],
      rounds: [],
      maxTokens: 1,
      deadline: req("answer").deadline,
    });
    expect(text).toBe("ab");
    expect(seen).toEqual([
      "b:complete:judge:small",
      "b:complete:draft:tiny",
      "a:stream:answer:big",
      "a:tools:big",
    ]);
  });

  it("an unset role takes the answer role (the directory falls back)", async () => {
    const seen: string[] = [];
    const a = stub("a", seen);
    const router = createLlmRouter(directory({ answer: role("answer", "a", "big", a) }));
    await router.complete(req("draft"));
    expect(seen).toEqual(["a:complete:draft:big"]);
  });

  it("reports tool calling from the tools role", () => {
    const a = stub("a", []);
    const on = createLlmRouter(directory({ answer: role("answer", "a", "m", a, true) }));
    const off = createLlmRouter(directory({ answer: role("answer", "a", "m", a, false) }));
    expect(on.capabilities().toolCalling).toBe(true);
    expect(off.capabilities().toolCalling).toBe(false);
  });

  it("fails as unreachable when no role resolves", async () => {
    const router = createLlmRouter(directory({}));
    await expect(router.complete(req("answer"))).rejects.toMatchObject({ code: "Unreachable" });
  });

  it("refuses a provider the directory does not allow", async () => {
    const a = stub("a", []);
    const router = createLlmRouter(directory({ answer: role("answer", "a", "m", a) }, ["a"]));
    await expect(router.complete(req("answer"))).rejects.toBeInstanceOf(NotLocalAddressError);
    await expect(router.stream(req("answer")).next()).rejects.toBeInstanceOf(NotLocalAddressError);
  });
});
