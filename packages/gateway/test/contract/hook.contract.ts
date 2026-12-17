// Contract suite for GatewayHookPort (spec 178 D3). Every adapter runs it: the harness names calls
// and what each must answer. A result has a known shape, never mutates what it was given, and a
// refusal never carries a secret the harness plants.
import { describe, expect, it } from "vitest";
import type { GatewayHookPort, HookContext, JsonRpcMessage } from "../../src/index.js";

export interface HookCase {
  readonly name: string;
  readonly ctx: HookContext;
  readonly expect: "continue" | "replace" | "refuse";
}

export interface HookHarness {
  readonly hook: GatewayHookPort;
  readonly cases: readonly HookCase[];
  /** A value (a header value, a key) that must never appear in a refusal or replacement. */
  readonly secret?: string;
  cleanup(): Promise<void>;
}

const deepFreeze = <T>(v: T): T => {
  if (v !== null && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
};

export const hookContract = (name: string, setup: () => Promise<HookHarness>): void => {
  describe(`GatewayHookPort contract: ${name}`, () => {
    it("has an id, an adapter name and a stage", async () => {
      const h = await setup();
      expect(h.hook.id).toMatch(/^[a-z0-9][a-z0-9-]*$/);
      expect(h.hook.adapter.length).toBeGreaterThan(0);
      expect(["request", "response"]).toContain(h.hook.stage);
      await h.cleanup();
    });

    it("answers each case as expected, in a known shape, without touching the input", async () => {
      const h = await setup();
      for (const c of h.cases) {
        const ctx = deepFreeze(structuredClone(c.ctx));
        const r = await h.hook.run(ctx);
        expect(r.action, c.name).toBe(c.expect);
        if (r.action === "refuse") expect(typeof r.message).toBe("string");
        if (r.action === "replace") {
          const m: JsonRpcMessage = r.message;
          expect(m.jsonrpc).toBe("2.0");
        }
        if (r.action === "continue" && r.headers) {
          for (const [k, v] of Object.entries(r.headers)) {
            expect(typeof k).toBe("string");
            expect(typeof v).toBe("string");
          }
        }
        if (h.secret !== undefined && r.action !== "continue") {
          expect(JSON.stringify(r), c.name).not.toContain(h.secret);
        }
      }
      await h.cleanup();
    });
  });
};
