// Contract suite for ImageUpdateSourcePort (ADR-0063, spec 075). Every adapter passes it: it
// describes itself, lists findings that fit the contract (a tag-free image, two different tags, a
// known update type, valid uses, a pull-request proposal only when the source proposes), lists
// each image and candidate once, never leaks a credential, and honours a deadline already past.
import { imageUpdateTypeSchema, imageUseSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ImageUpdateSourcePort, isPortError, splitImageRef } from "../../src/index.js";

export interface ImageUpdateSourceHarness {
  readonly port: ImageUpdateSourcePort;
  readonly expected: { readonly id: string; readonly adapter: string; readonly proposes: boolean };
  /** Findings the seeded source must report, as `image@candidate`. */
  readonly expectedIds: readonly string[];
  /**
   * Makes the next read fail as the source being unreachable; returns what undoes it. Absent when
   * the adapter cannot be made to fail.
   */
  breakSource?(): Promise<() => Promise<void>>;
  /** A planted credential the adapter was configured with; it must appear in no message. */
  readonly secret?: string;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

export const imageUpdateSourceContract = (
  name: string,
  setup: () => Promise<ImageUpdateSourceHarness>,
): void => {
  describe(`ImageUpdateSourcePort contract: ${name}`, () => {
    let h: ImageUpdateSourceHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("describes itself", () => {
      expect(h.port.describe()).toMatchObject(h.expected);
    });

    it("lists the seeded findings, each image and candidate once", async () => {
      const r = await h.port.listFindings(future(30_000));
      const ids = r.findings.map((f) => `${f.image}@${f.candidate}`);
      expect(new Set(ids).size).toBe(ids.length);
      expect([...ids].sort()).toEqual([...h.expectedIds].sort());
      expect(r.notComparable).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(r.notComparable)).toBe(true);
    });

    it("gives every finding a tag-free image, two different tags, a known type and valid uses", async () => {
      const r = await h.port.listFindings(future(30_000));
      for (const f of r.findings) {
        expect(f.image).not.toMatch(/[@\s]/);
        expect(splitImageRef(f.image).tag).toBeNull();
        expect(f.current).not.toBe("");
        expect(f.candidate).not.toBe("");
        expect(f.current).not.toBe(f.candidate);
        expect(imageUpdateTypeSchema.safeParse(f.updateType).success).toBe(true);
        for (const u of f.uses) expect(imageUseSchema.safeParse(u).success).toBe(true);
        expect(f.notes).toHaveProperty("text");
        expect(f.notes).toHaveProperty("url");
      }
    });

    it("reports a pull-request proposal only when the source proposes", async () => {
      const r = await h.port.listFindings(future(30_000));
      for (const f of r.findings) {
        if (!h.expected.proposes) expect(f.proposal).toBeNull();
        else if (f.proposal) expect(f.proposal.kind).toBe("pull-request");
      }
    });

    it("names each image it did not check with a reason", async () => {
      const r = await h.port.listFindings(future(30_000));
      for (const n of r.notChecked) {
        expect(n.image).not.toBe("");
        expect(n.reason).not.toBe("");
      }
    });

    it("throws Unreachable for a deadline already past", async () => {
      const err = await h.port.listFindings(new Date(Date.now() - 1000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isPortError(err, "Unreachable")).toBe(true);
    });

    it("throws only a PortError when the source is down, and leaks no credential", async () => {
      if (!h.breakSource) return;
      const undo = await h.breakSource();
      try {
        const err = await h.port.listFindings(future(30_000)).then(
          () => null,
          (e: unknown) => e,
        );
        expect(isPortError(err)).toBe(true);
        if (h.secret && err instanceof Error) {
          expect(err.message).not.toContain(h.secret);
          expect(String(err.cause ?? "")).not.toContain(h.secret);
        }
      } finally {
        await undo();
      }
    });
  });
};
