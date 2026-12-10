// Spec 018 US1: the model stream is closed once on every exit that leaves it unfinished.
import { describe, expect, it } from "vitest";
import type { LlmProviderPort, LlmStreamEnd } from "../src/ports/llm-provider.js";
import { ask, makeQa } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";

type Step = { readonly chunk: string } | { readonly fail: Error } | { readonly end: LlmStreamEnd };

interface ScriptedStream {
  readonly llm: LlmProviderPort;
  readonly returns: { count: number };
}

/** A hand-rolled stream: `next()` plays the steps; `return()` counts calls and may throw. */
const scripted = (
  steps: readonly Step[],
  opts: { returnThrows?: boolean } = {},
): ScriptedStream => {
  const returns = { count: 0 };
  const base = createStubLlm();
  const stream = (): AsyncGenerator<string, LlmStreamEnd, void> => {
    let i = 0;
    const gen: AsyncGenerator<string, LlmStreamEnd, void> = {
      next: async () => {
        const step = steps[i++];
        if (step === undefined) return { done: true, value: { stopReason: "stop" } };
        if ("fail" in step) throw step.fail;
        if ("end" in step) return { done: true, value: step.end };
        return { done: false, value: step.chunk };
      },
      return: async (value) => {
        returns.count++;
        if (opts.returnThrows) throw new Error("return failed");
        return { done: true, value: value ?? { stopReason: "stop" } };
      },
      throw: async (e: unknown) => {
        throw e;
      },
      [Symbol.asyncIterator]() {
        return gen;
      },
      [Symbol.asyncDispose]: async () => undefined,
    };
    return gen;
  };
  return { llm: { ...base, stream }, returns };
};

const run = async (s: ScriptedStream) => {
  const h = makeQa({}, { llm: s.llm });
  return ask(h, "backups nightly");
};

describe("model stream cleanup (spec 018 US1)", () => {
  it("a throw after the stream started returns the generator once; the turn fails", async () => {
    const s = scripted([{ chunk: "Backups run nightly [S1]. " }, { fail: new Error("boom") }]);
    const out = await run(s);
    expect(out.result.answer.state).toBe("failed");
    expect(s.returns.count).toBe(1);
  });

  it("the no-support stop returns the generator once; the turn abstains", async () => {
    const s = scripted([{ chunk: "NO_SUPPORTED_ANSWER. " }, { chunk: "never read" }]);
    const out = await run(s);
    expect(out.result.answer.state).toBe("abstained");
    expect(s.returns.count).toBe(1);
  });

  it("a stream that ends on its own is not returned again", async () => {
    const s = scripted([{ chunk: "Backups run nightly [S1]." }, { end: { stopReason: "stop" } }]);
    const out = await run(s);
    expect(out.result.answer.state).toBe("answered");
    expect(s.returns.count).toBe(0);
  });

  it("an error from return() leaves the outcome unchanged", async () => {
    const failing = scripted(
      [{ chunk: "Backups run nightly [S1]. " }, { fail: new Error("boom") }],
      {
        returnThrows: true,
      },
    );
    expect((await run(failing)).result.answer.state).toBe("failed");
    expect(failing.returns.count).toBe(1);
    const noSupport = scripted([{ chunk: "NO_SUPPORTED_ANSWER. " }, { chunk: "more" }], {
      returnThrows: true,
    });
    expect((await run(noSupport)).result.answer.state).toBe("abstained");
    expect(noSupport.returns.count).toBe(1);
  });
});
