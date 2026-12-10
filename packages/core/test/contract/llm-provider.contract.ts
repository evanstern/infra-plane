// Contract suite for LlmProviderPort (specs/007-cited-qa/contracts/llm-provider-port.md).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CompletionRequest,
  type LlmProviderPort,
  type LlmStreamEnd,
  PortError,
} from "../../src/index.js";

export interface LlmContractHarness {
  readonly port: LlmProviderPort;
  /** The harness arranges the provider so these requests behave as named. */
  readonly requests: {
    /** Streams exactly `expectedDeltas` joined to `expectedText`, then ends normally. */
    readonly normal: CompletionRequest;
    readonly expectedDeltas: readonly string[];
    readonly expectedText: string;
    /** The provider stalls past the request deadline. */
    readonly stalled: () => CompletionRequest;
    /** The provider ends the stream without the end-of-stream signal. */
    readonly truncated: CompletionRequest;
    /** The provider stops at the length limit: streams `expectedDeltas`, then a length finish. */
    readonly lengthCut: CompletionRequest;
    /**
     * The provider sends a normal finish reason, then closes without the end-of-stream signal.
     * Streams `expectedDeltas`. (For an adapter with no such signal, this is a normal end.)
     */
    readonly finishedWithoutDone: CompletionRequest;
  };
  cleanup(): Promise<void>;
}

const drain = async (it: AsyncIterable<string>): Promise<string[]> => {
  const out: string[] = [];
  for await (const d of it) out.push(d);
  return out;
};

/** Drains a stream and returns the deltas together with the generator's return value. */
const drainWithEnd = async (
  gen: AsyncGenerator<string, LlmStreamEnd, void>,
): Promise<{ deltas: string[]; end: LlmStreamEnd }> => {
  const deltas: string[] = [];
  for (;;) {
    const r = await gen.next();
    if (r.done) return { deltas, end: r.value };
    deltas.push(r.value);
  }
};

const thrown = async (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => undefined,
    (e: unknown) => e,
  );

export const llmProviderContract = (name: string, setup: () => Promise<LlmContractHarness>) => {
  describe(`LlmProviderPort contract: ${name}`, () => {
    let h: LlmContractHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h?.cleanup();
    });

    it("streams deltas in order and ends", async () => {
      const deltas = await drain(h.port.stream(h.requests.normal));
      expect(deltas).toEqual([...h.requests.expectedDeltas]);
    });

    it("a normal stream returns stopReason stop", async () => {
      const { end } = await drainWithEnd(h.port.stream(h.requests.normal));
      expect(end.stopReason).toBe("stop");
    });

    it("a stream stopped at the length limit returns stopReason length", async () => {
      const { deltas, end } = await drainWithEnd(h.port.stream(h.requests.lengthCut));
      expect(deltas).toEqual([...h.requests.expectedDeltas]);
      expect(end.stopReason).toBe("length");
    });

    it("a stream with a finish reason but no end signal ends normally with the full text", async () => {
      const { deltas, end } = await drainWithEnd(h.port.stream(h.requests.finishedWithoutDone));
      expect(deltas.join("")).toBe(h.requests.expectedText);
      expect(end.stopReason).toBe("stop");
    });

    it("complete returns the whole reply", async () => {
      expect(await h.port.complete(h.requests.normal)).toBe(h.requests.expectedText);
    });

    it("raises Unreachable within 500 ms of a passed deadline", async () => {
      const req = h.requests.stalled();
      const err = await thrown(() => drain(h.port.stream(req)));
      const lateBy = Date.now() - req.deadline.getTime();
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Unreachable");
      expect(lateBy).toBeLessThan(500);
    });

    it("raises Invalid for a truncated stream", async () => {
      const err = await thrown(() => drain(h.port.stream(h.requests.truncated)));
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Invalid");
    });

    it("declares capabilities as booleans", () => {
      const c = h.port.capabilities();
      expect(typeof c.streaming).toBe("boolean");
      expect(typeof c.nativeCitations).toBe("boolean");
    });
  });
};
