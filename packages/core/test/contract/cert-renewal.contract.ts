// Contract suite for CertRenewalPort (ADR-0094, spec 111). A case whose harness hook is omitted is
// skipped. The port lists declared renewals, previews their steps and runs them; a non-zero exit is
// a result that stops the run, and every other failure is a PortError.
import { CERT_RENEWAL_OUTPUT_TAIL_MAX, certRenewalResultSchema } from "@infra-plane/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { type CertRenewalPort, isPortError } from "../../src/index.js";

export interface CertRenewalHarness {
  readonly port: CertRenewalPort;
  /** A renewal whose steps all exit 0; `reload` says whether it declares a reload step. */
  readonly good: { readonly id: string; readonly reload: boolean };
  /** A renewal whose renew step exits non-zero, and the code. It declares a reload step. */
  readonly failingRenew?: { readonly id: string; readonly exitCode: number };
  /** A renewal whose renew step prints more than the tail cap. */
  readonly loud?: string;
  /** A renewal whose host cannot be reached. */
  readonly unreachable?: string;
  cleanup(): Promise<void>;
}

const soon = () => new Date(Date.now() + 30_000);

export const certRenewalContract = (
  name: string,
  build: () => Promise<CertRenewalHarness>,
): void => {
  describe(`CertRenewalPort contract: ${name}`, () => {
    let h: CertRenewalHarness | undefined;
    const harness = async (): Promise<CertRenewalHarness> => {
      h ??= await build();
      return h;
    };
    afterAll(async () => {
      await h?.cleanup();
    });

    it("names its kind and lists targets with unique ids and an expiry item each", async () => {
      const { port, good } = await harness();
      expect(port.kind).not.toBe("");
      const targets = port.targets();
      expect(new Set(targets.map((t) => t.id)).size).toBe(targets.length);
      const t = targets.find((x) => x.id === good.id);
      expect(t).toBeDefined();
      expect(t?.item.length).toBeGreaterThan(0);
      expect(t?.renew.length).toBeGreaterThan(0);
      expect(t?.timeoutSec).toBeGreaterThan(0);
    });

    it("previews the steps as text that names the host and the renew command", async () => {
      const { port, good } = await harness();
      const t = port.targets().find((x) => x.id === good.id);
      const text = await port.preview(good.id);
      expect(text).toContain(t?.host ?? "");
      expect(text).toContain(t?.renew[0] ?? "");
    });

    it("refuses an unknown id with NotFound, for preview and renew", async () => {
      const { port } = await harness();
      await expect(port.preview("no-such-renewal")).rejects.toSatisfy((e) =>
        isPortError(e, "NotFound"),
      );
      await expect(port.renew("no-such-renewal", soon())).rejects.toSatisfy((e) =>
        isPortError(e, "NotFound"),
      );
    });

    it("runs renew then reload and returns steps that satisfy the schema", async () => {
      const { port, good } = await harness();
      const r = await port.renew(good.id, soon());
      expect(certRenewalResultSchema.parse(r)).toEqual(r);
      expect(r.steps.map((s) => s.name)).toEqual(good.reload ? ["renew", "reload"] : ["renew"]);
      expect(r.steps.every((s) => s.exitCode === 0)).toBe(true);
    });

    it("stops after a failing renew: the exit code is a result and reload does not run", async () => {
      const { port, failingRenew } = await harness();
      if (!failingRenew) return;
      const r = await port.renew(failingRenew.id, soon());
      expect(r.steps).toHaveLength(1);
      expect(r.steps[0]?.name).toBe("renew");
      expect(r.steps[0]?.exitCode).toBe(failingRenew.exitCode);
    });

    it("caps an output tail", async () => {
      const { port, loud } = await harness();
      if (!loud) return;
      const r = await port.renew(loud, soon());
      for (const s of r.steps) {
        expect(s.outputTail.length).toBeLessThanOrEqual(CERT_RENEWAL_OUTPUT_TAIL_MAX);
      }
      expect(r.steps[0]?.outputTail.length).toBe(CERT_RENEWAL_OUTPUT_TAIL_MAX);
    });

    it("throws Unreachable when the host cannot be reached", async () => {
      const { port, unreachable } = await harness();
      if (!unreachable) return;
      await expect(port.renew(unreachable, soon())).rejects.toSatisfy((e) =>
        isPortError(e, "Unreachable"),
      );
    });

    it("throws Unreachable for a deadline already past", async () => {
      const { port, good } = await harness();
      await expect(port.renew(good.id, new Date(Date.now() - 1000))).rejects.toSatisfy((e) =>
        isPortError(e, "Unreachable"),
      );
    });
  });
};
