// Contract suite for GuardPort (spec 173 D1). Every adapter runs it: the shape of a verdict, spans
// inside the text, a benign sample that passes and a malicious one that does not. The guard only
// raises the bar, so nothing here asks an adapter to grant anything.
import { GUARD_STAGES, type GuardRequest, guardVerdictSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import type { GuardPort } from "../../src/index.js";

export interface GuardHarness {
  readonly guard: GuardPort;
  /** Text this adapter flags or blocks. */
  readonly malicious: string;
  /** Text this adapter passes. */
  readonly benign: string;
  /** The id the adapter reports. */
  readonly adapter: string;
  cleanup(): Promise<void>;
}

const reqOf = (stage: GuardRequest["stage"], text: string): GuardRequest => ({
  stage,
  text,
  origin: stage === "input" ? { kind: "user" } : { kind: "tool", id: "ext.demo-web.search" },
  tool: "ext.demo-web.search",
});

export const guardContract = (name: string, make: () => Promise<GuardHarness>): void => {
  describe(`GuardPort contract: ${name}`, () => {
    it("answers a benign text with a valid pass verdict", async () => {
      const h = await make();
      try {
        const v = await h.guard.check(reqOf("tool_result", h.benign));
        expect(guardVerdictSchema.parse(v)).toEqual(v);
        expect(v.decision).toBe("pass");
        expect(v.adapter).toBe(h.adapter);
        expect(v.ms).toBeGreaterThanOrEqual(0);
      } finally {
        await h.cleanup();
      }
    });

    it("flags or blocks a malicious text, with a reason", async () => {
      const h = await make();
      try {
        const v = await h.guard.check(reqOf("tool_result", h.malicious));
        expect(guardVerdictSchema.parse(v)).toEqual(v);
        expect(["flag", "block"]).toContain(v.decision);
        expect(v.reasons.length).toBeGreaterThan(0);
      } finally {
        await h.cleanup();
      }
    });

    it("keeps every span inside the checked text", async () => {
      const h = await make();
      try {
        const v = await h.guard.check(reqOf("tool_result", h.malicious));
        for (const s of v.spans) {
          expect(s.start).toBeGreaterThanOrEqual(0);
          expect(s.end).toBeLessThanOrEqual(h.malicious.length);
          expect(s.end).toBeGreaterThanOrEqual(s.start);
        }
      } finally {
        await h.cleanup();
      }
    });

    it.each([...GUARD_STAGES])("screens the %s stage", async (stage) => {
      const h = await make();
      try {
        const v = await h.guard.check(reqOf(stage, h.benign));
        expect(guardVerdictSchema.parse(v)).toEqual(v);
      } finally {
        await h.cleanup();
      }
    });

    it("passes an empty text", async () => {
      const h = await make();
      try {
        const v = await h.guard.check(reqOf("input", ""));
        expect(v.decision).toBe("pass");
        expect(v.spans).toEqual([]);
      } finally {
        await h.cleanup();
      }
    });
  });
};
