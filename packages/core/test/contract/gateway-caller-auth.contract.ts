// Contract suite for GatewayCallerAuthPort (ADR-0070, spec 077 D1). The harness holds one valid
// credential (as an `Authorization` header) that maps to `caller`, and a revoked or unknown one.
import { describe, expect, it } from "vitest";
import type { GatewayCaller, GatewayCallerAuthPort } from "../../src/index.js";

export interface GatewayCallerAuthHarness {
  readonly port: GatewayCallerAuthPort;
  /** A header the port accepts, and who it identifies. */
  readonly valid: { readonly authorization: string; readonly caller: GatewayCaller };
  /** A header the port refuses (unknown or revoked credential). */
  readonly invalid: string;
  cleanup(): Promise<void>;
}

export const gatewayCallerAuthContract = (
  name: string,
  setup: () => Promise<GatewayCallerAuthHarness>,
): void => {
  describe(`GatewayCallerAuthPort contract: ${name}`, () => {
    it("accepts a valid credential and says who it is and which upstreams it may reach", async () => {
      const h = await setup();
      const r = await h.port.authenticate(h.valid.authorization);
      expect(r).toEqual({ ok: true, caller: h.valid.caller });
      await h.cleanup();
    });

    it("refuses a missing header as `missing`", async () => {
      const h = await setup();
      expect(await h.port.authenticate(undefined)).toEqual({ ok: false, reason: "missing" });
      expect(await h.port.authenticate("")).toEqual({ ok: false, reason: "missing" });
      await h.cleanup();
    });

    it("refuses a credential it does not know, or one in the wrong scheme, as `invalid`", async () => {
      const h = await setup();
      expect(await h.port.authenticate(h.invalid)).toEqual({ ok: false, reason: "invalid" });
      expect(await h.port.authenticate("Basic dXNlcjpwYXNz")).toEqual({
        ok: false,
        reason: "invalid",
      });
      await h.cleanup();
    });

    it("never puts the credential in its result", async () => {
      const h = await setup();
      const r = await h.port.authenticate(h.valid.authorization);
      const token = h.valid.authorization.replace(/^Bearer\s+/i, "");
      expect(JSON.stringify(r)).not.toContain(token);
      await h.cleanup();
    });
  });
};
