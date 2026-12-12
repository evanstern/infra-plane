// Contract suite for HostActionsPort (ADR-0042, spec 063). A case whose harness hook is omitted is
// skipped. The port has one write, `patch`, and the suite pins that it says so, bounds its answer
// and fails with exactly one of the five words.
import { HOST_PATCH_SCOPES, hostPatchResultSchema } from "@infra-plane/contracts";
import { afterAll, describe, expect, it } from "vitest";
import {
  type HostActionsPort,
  type HostErrorWord,
  type HostTarget,
  isHostActionsError,
} from "../../src/index.js";

export interface HostActionsHarness {
  readonly port: HostActionsPort;
  /** A target whose patch succeeds. */
  readonly good: HostTarget;
  /** A target whose patch fails with an error word. */
  readonly failing?: { readonly target: HostTarget; readonly word: HostErrorWord };
  cleanup(): Promise<void>;
}

const soon = () => new Date(Date.now() + 30_000);

export const hostActionsContract = (
  name: string,
  build: () => Promise<HostActionsHarness>,
): void => {
  describe(`HostActionsPort contract: ${name}`, () => {
    let h: HostActionsHarness | undefined;
    const harness = async (): Promise<HostActionsHarness> => {
      h ??= await build();
      return h;
    };
    afterAll(async () => {
      await h?.cleanup();
    });

    it("names its actions and scopes: patch, all and security, and nothing else", async () => {
      const { port } = await harness();
      const caps = port.capabilities();
      expect(caps.actions).toEqual(["patch"]);
      expect([...caps.scopes].sort()).toEqual([...HOST_PATCH_SCOPES].sort());
    });

    it("lists targets placed on inventory entities", async () => {
      const { port, good } = await harness();
      expect(port.targets().map((t) => t.entity)).toContain(good.entity);
    });

    it("patches a target and returns a result that satisfies the schema", async () => {
      const { port, good } = await harness();
      for (const scope of HOST_PATCH_SCOPES) {
        const r = await port.patch(good, { scope }, soon());
        expect(hostPatchResultSchema.parse(r)).toEqual(r);
        expect(r.outcome).toBe("succeeded");
        expect(r.exitStatus).toBe(0);
      }
    });

    it("fails with a timeout when the deadline is already past", async () => {
      const { port, good } = await harness();
      const err = await port.patch(good, { scope: "all" }, new Date(Date.now() - 1)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostActionsError(err, "timeout")).toBe(true);
    });

    it("refuses a scope it does not know and a target it does not hold, as unsupported", async () => {
      const { port, good } = await harness();
      const bad = await port.patch(good, { scope: "everything" as never }, soon()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostActionsError(bad, "unsupported")).toBe(true);
      const unknown = await port.patch({ entity: "vm:1" }, { scope: "all" }, soon()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostActionsError(unknown, "unsupported")).toBe(true);
    });

    it("fails with exactly one word", async () => {
      const { port, failing } = await harness();
      if (!failing) return;
      const err = await port.patch(failing.target, { scope: "all" }, soon()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostActionsError(err, failing.word)).toBe(true);
    });
  });
};
