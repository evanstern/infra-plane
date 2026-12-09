// Contract suite for LlmProviderPort (specs/007-cited-qa/contracts/llm-provider-port.md).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CompletionRequest, type LlmProviderPort, PortError } from "../../src/index.js";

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
  };
  cleanup(): Promise<void>;
}

const drain = async (it: AsyncIterable<string>): Promise<string[]> => {
  const out: string[] = [];
  for await (const d of it) out.push(d);
  return out;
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
