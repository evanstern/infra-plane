import type { GuardRequest, GuardVerdict } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { chunkText, createGuardChain, DEFAULT_GUARD_FAIL, type GuardPort } from "../src/index.js";

const req = (text: string, stage: GuardRequest["stage"] = "tool_result"): GuardRequest => ({
  stage,
  text,
  origin: { kind: "tool", id: "ext.demo-web.search" },
});

const verdict = (
  decision: GuardVerdict["decision"],
  adapter: string,
  extra: Partial<GuardVerdict> = {},
): GuardVerdict => ({
  decision,
  reasons: decision === "pass" ? [] : [{ code: `${adapter}-code`, message: `${adapter} said so` }],
  spans: [],
  adapter,
  ms: 1,
  ...extra,
});

const fixed = (decision: GuardVerdict["decision"], adapter: string) => {
  const seen: GuardRequest[] = [];
  const guard: GuardPort = {
    check: async (r) => {
      seen.push(r);
      return verdict(decision, adapter);
    },
  };
  return { guard, seen };
};

describe("guard chain verdicts", () => {
  it("is off with no adapters: everything passes", async () => {
    const chain = createGuardChain({ adapters: [] });
    expect(chain.enabled).toBe(false);
    expect((await chain.check(req("anything"))).decision).toBe("pass");
  });

  it("runs every adapter in order and the worst verdict wins, reasons merged", async () => {
    const a = fixed("flag", "heuristic");
    const b = fixed("pass", "llm-judge");
    const chain = createGuardChain({
      adapters: [
        { id: "heuristic", guard: a.guard },
        { id: "llm-judge", guard: b.guard },
      ],
    });
    const v = await chain.check(req("text"));
    expect(v.decision).toBe("flag");
    expect(v.reasons.map((r) => r.code)).toEqual(["heuristic-code"]);
    expect(a.seen).toHaveLength(1);
    expect(b.seen).toHaveLength(1);
    expect(v.adapter).toBe("heuristic+llm-judge");
  });

  it("a block ends the chain; a flag does not", async () => {
    const a = fixed("block", "heuristic");
    const b = fixed("flag", "llm-judge");
    const chain = createGuardChain({
      adapters: [
        { id: "heuristic", guard: a.guard },
        { id: "llm-judge", guard: b.guard },
      ],
    });
    expect((await chain.check(req("t"))).decision).toBe("block");
    expect(b.seen).toHaveLength(0);
  });
});

describe("guard chain chunking", () => {
  it("cuts long text into overlapping chunks", () => {
    const text = "x".repeat(10_000);
    const chunks = chunkText(text, 4000, 200);
    expect(chunks.map((c) => c.offset)).toEqual([0, 3800, 7600]);
    expect(chunks.at(-1)?.text.length).toBe(2400);
    expect(chunkText("short", 4000)).toEqual([{ offset: 0, text: "short" }]);
  });

  it("the worst chunk wins and spans map back to the full text", async () => {
    const needle = "NEEDLE";
    const text = `${"a".repeat(5000)}${needle}${"b".repeat(100)}`;
    const marker: GuardPort = {
      check: async (r) => {
        const at = r.text.indexOf(needle);
        return at === -1
          ? verdict("pass", "marker")
          : verdict("flag", "marker", { spans: [{ start: at, end: at + needle.length }] });
      },
    };
    const chain = createGuardChain({ adapters: [{ id: "marker", guard: marker, maxChars: 4000 }] });
    const v = await chain.check(req(text));
    expect(v.decision).toBe("flag");
    expect(v.spans).toHaveLength(1);
    expect(text.slice(v.spans[0]?.start, v.spans[0]?.end)).toBe(needle);
  });

  it("a needle in the overlap is seen once and mapped once", async () => {
    const needle = "NEEDLE";
    const text = `${"a".repeat(3900)}${needle}${"b".repeat(3000)}`;
    const marker: GuardPort = {
      check: async (r) => {
        const at = r.text.indexOf(needle);
        return at === -1
          ? verdict("pass", "marker")
          : verdict("flag", "marker", { spans: [{ start: at, end: at + needle.length }] });
      },
    };
    const chain = createGuardChain({ adapters: [{ id: "marker", guard: marker, maxChars: 4000 }] });
    const v = await chain.check(req(text));
    expect(v.spans).toHaveLength(1);
    expect(text.slice(v.spans[0]?.start, v.spans[0]?.end)).toBe(needle);
  });
});

describe("guard chain failure modes", () => {
  const broken: GuardPort = {
    check: async () => {
      throw new Error("down");
    },
  };

  it("has the default modes of D4", () => {
    expect(DEFAULT_GUARD_FAIL).toEqual({
      input: "open",
      tool_result: "closed",
      output: "open",
      memory: "closed",
    });
    expect(createGuardChain({ adapters: [] }).fail).toEqual(DEFAULT_GUARD_FAIL);
  });

  it("closed: an adapter error is a flag with guard-unavailable, never a block", async () => {
    const chain = createGuardChain({ adapters: [{ id: "llm-judge", guard: broken }] });
    const v = await chain.check(req("t", "tool_result"));
    expect(v.decision).toBe("flag");
    expect(v.reasons[0]?.code).toBe("guard-unavailable");
  });

  it("open: an adapter error is a pass that keeps the reason as a note", async () => {
    const chain = createGuardChain({ adapters: [{ id: "llm-judge", guard: broken }] });
    const v = await chain.check(req("t", "input"));
    expect(v.decision).toBe("pass");
    expect(v.reasons[0]?.code).toBe("guard-unavailable");
  });

  it("the modes are set per stage", async () => {
    const chain = createGuardChain({
      adapters: [{ id: "x", guard: broken }],
      fail: { input: "closed", tool_result: "open" },
    });
    expect((await chain.check(req("t", "input"))).decision).toBe("flag");
    expect((await chain.check(req("t", "tool_result"))).decision).toBe("pass");
  });

  it("a timeout is an error, and the other adapters still run", async () => {
    const slow: GuardPort = { check: () => new Promise(() => undefined) };
    const ok = fixed("flag", "heuristic");
    const chain = createGuardChain({
      adapters: [
        { id: "llm-judge", guard: slow },
        { id: "heuristic", guard: ok.guard },
      ],
      timeoutMs: 20,
    });
    const v = await chain.check(req("t", "tool_result"));
    expect(v.decision).toBe("flag");
    expect(v.reasons.map((r) => r.code).sort()).toEqual(["guard-unavailable", "heuristic-code"]);
  });

  it("an adapter error does not hide a block from another adapter", async () => {
    const blocker = fixed("block", "heuristic");
    const chain = createGuardChain({
      adapters: [
        { id: "x", guard: broken },
        { id: "heuristic", guard: blocker.guard },
      ],
    });
    expect((await chain.check(req("t", "input"))).decision).toBe("block");
  });
});
