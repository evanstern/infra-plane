// Contract suite for AgentRuntimePort (ADR-0008, spec 052). A fresh harness per case. The task
// must be one the adapter can finish by itself when polled (no plan pause), so every case can run
// a run to its end by calling events and get repeatedly.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type AgentRunState,
  type AgentRuntimePort,
  isAgentRunFinal,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface AgentRuntimeContractHarness {
  readonly runtime: AgentRuntimePort;
  /** A task that finishes without any pause. */
  readonly task: string;
  /** A ref the runtime does not know. */
  readonly missingRef: string;
  cleanup(): Promise<void>;
}

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

const drive = async (rt: AgentRuntimePort, ref: string): Promise<AgentRunState> => {
  for (let i = 0; i < 100; i++) {
    await rt.events(ref);
    const s = await rt.get(ref);
    if (isAgentRunFinal(s.state)) return s.state;
  }
  throw new Error("run did not finish");
};

export const agentRuntimeContract = (
  name: string,
  setup: () => Promise<AgentRuntimeContractHarness>,
): void => {
  describe(`AgentRuntimePort contract: ${name}`, () => {
    let h: AgentRuntimeContractHarness;
    beforeEach(async () => {
      h = await setup();
    });
    afterEach(async () => {
      await h.cleanup();
    });
    const ctx = { contextIds: ["vm:101"] };

    it("1. names its kind and declares capabilities", () => {
      expect(h.runtime.kind.length).toBeGreaterThan(0);
      const c = h.runtime.capabilities();
      expect(typeof c.stream).toBe("boolean");
      expect(typeof c.cancel).toBe("boolean");
      expect(typeof c.resume).toBe("boolean");
    });

    it("2. submits a task and returns a ref in a non-final state", async () => {
      const s = await h.runtime.submit(h.task, ctx, "k-1");
      expect(s.ref.length).toBeGreaterThan(0);
      expect(isAgentRunFinal(s.state)).toBe(false);
      expect((await h.runtime.get(s.ref)).ref).toBe(s.ref);
    });

    it("3. is idempotent on the key, and distinct keys give distinct runs", async () => {
      const a = await h.runtime.submit(h.task, ctx, "k-1");
      const again = await h.runtime.submit(h.task, ctx, "k-1");
      const other = await h.runtime.submit(h.task, ctx, "k-2");
      expect(again.ref).toBe(a.ref);
      expect(other.ref).not.toBe(a.ref);
    });

    it("4. throws NotFound for an unknown ref", async () => {
      await expectPortError(h.runtime.get(h.missingRef), "NotFound");
      await expectPortError(h.runtime.events(h.missingRef), "NotFound");
      await expectPortError(h.runtime.cancel(h.missingRef), "NotFound");
    });

    it("5. serves events in order with a cursor, and only newer ones after it", async () => {
      const { ref } = await h.runtime.submit(h.task, ctx, "k-1");
      await drive(h.runtime, ref);
      const all = await h.runtime.events(ref);
      expect(all.events.length).toBeGreaterThan(0);
      const seqs = all.events.map((e) => e.seq);
      expect([...seqs].sort((x, y) => x - y)).toEqual(seqs);
      expect(new Set(seqs).size).toBe(seqs.length);
      for (const e of all.events) expect(e.at).toBeInstanceOf(Date);
      const rest = await h.runtime.events(ref, all.cursor);
      expect(rest.events).toEqual([]);
      const mid = seqs[0];
      if (mid !== undefined) {
        const after = await h.runtime.events(ref, mid);
        expect(after.events.every((e) => e.seq > mid)).toBe(true);
      }
    });

    it("6. finishes a run that needs nothing, with a final status event", async () => {
      const { ref } = await h.runtime.submit(h.task, ctx, "k-1");
      expect(await drive(h.runtime, ref)).toBe("completed");
      const { events } = await h.runtime.events(ref);
      const last = [...events].reverse().find((e) => e.type === "status");
      expect(last).toMatchObject({ type: "status", state: "completed" });
    });

    it("7. cancels a run, and leaves a finished run as it is", async (t) => {
      if (!h.runtime.capabilities().cancel) return t.skip();
      const a = await h.runtime.submit(h.task, ctx, "k-1");
      expect((await h.runtime.cancel(a.ref)).state).toBe("canceled");
      expect((await h.runtime.get(a.ref)).state).toBe("canceled");
      const b = await h.runtime.submit(h.task, ctx, "k-2");
      await drive(h.runtime, b.ref);
      expect((await h.runtime.cancel(b.ref)).state).toBe("completed");
    });

    it("8. refuses to resume a run that is not waiting", async (t) => {
      if (!h.runtime.capabilities().resume) return t.skip();
      const { ref } = await h.runtime.submit(h.task, ctx, "k-1");
      await expectPortError(h.runtime.resume(ref, "go on"), "Conflict");
    });
  });
};
