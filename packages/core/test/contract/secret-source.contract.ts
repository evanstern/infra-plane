// Contract suite for SecretSourcePort (spec 057). Every object a source returns must pass a strict
// schema (an unknown key is refused), and no string the harness names as a secret may appear in
// any output. A case whose fixture the harness omits is skipped.
import { secretMetaSchema, secretRefSchema, secretSourceIssueSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PortError,
  type PortErrorCode,
  type SecretListing,
  type SecretSourcePort,
} from "../../src/index.js";

export type { SecretListing };

/** Throws when any object in the listing has an unknown key, or the text holds a forbidden string. */
export const assertNoValues = (listing: SecretListing, neverContains: readonly string[]): void => {
  for (const s of listing.secrets) secretMetaSchema.parse(s);
  for (const r of listing.references) secretRefSchema.parse(r);
  for (const i of listing.issues) secretSourceIssueSchema.parse(i);
  const text = JSON.stringify(listing);
  for (const bad of neverContains) {
    if (bad.length > 0 && text.includes(bad)) throw new Error("a secret string reached the output");
  }
};

export interface SecretSourceFixtures {
  /** A managed secret the source must list (needs the `manager` role). */
  readonly secret?: { readonly name: string; readonly folder: string | null };
  /** A reference the source must list (needs the `references` role). */
  readonly reference?: { readonly stack: string; readonly name: string; readonly inline?: boolean };
}

export interface SecretSourceHarness {
  readonly source: SecretSourcePort;
  readonly fixtures: SecretSourceFixtures;
  /** Strings the backing data holds that must never appear in an output (passwords, notes, ...). */
  readonly neverContains?: readonly string[];
  unreachable?(): SecretSourcePort;
  forbidden?(): SecretSourcePort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const secretSourceContract = (
  name: string,
  setup: () => Promise<SecretSourceHarness>,
): void => {
  describe(`SecretSourcePort contract: ${name}`, () => {
    let h: SecretSourceHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. describes itself with an id, a kind and at least one role", () => {
      const d = h.source.describe();
      expect(d.id.length).toBeGreaterThan(0);
      expect(d.kind.length).toBeGreaterThan(0);
      expect(d.roles.length).toBeGreaterThan(0);
      for (const r of d.roles) expect(["references", "manager"]).toContain(r);
    });

    it("2. returns every object passing the strict schema, with no value string", async () => {
      const listing = await h.source.list(future(5000));
      expect(Array.isArray(listing.secrets)).toBe(true);
      expect(Array.isArray(listing.references)).toBe(true);
      expect(Array.isArray(listing.issues)).toBe(true);
      expect(() => assertNoValues(listing, h.neverContains ?? [])).not.toThrow();
    });

    it("3. returns managed secrets only with the manager role, references only with references", async () => {
      const roles = h.source.describe().roles;
      const listing = await h.source.list(future(5000));
      if (!roles.includes("manager")) expect(listing.secrets).toEqual([]);
      if (!roles.includes("references")) expect(listing.references).toEqual([]);
    });

    it("4. stamps its own id on every secret and reference", async () => {
      const id = h.source.describe().id;
      const listing = await h.source.list(future(5000));
      for (const s of listing.secrets) expect(s.sourceId).toBe(id);
      for (const r of listing.references) expect(r.sourceId).toBe(id);
    });

    it("5. lists a managed secret with its name and folder", async (ctx) => {
      const f = h.fixtures.secret;
      if (!f) return ctx.skip();
      const found = (await h.source.list(future(5000))).secrets.find(
        (s) => s.name === f.name && s.folder === f.folder,
      );
      expect(found, "the secret fixture is listed").toBeDefined();
    });

    it("6. gives times as ISO strings or null", async () => {
      for (const s of (await h.source.list(future(5000))).secrets) {
        for (const t of [s.createdAt, s.revisedAt]) {
          if (t === null) continue;
          expect(Number.isNaN(Date.parse(t))).toBe(false);
        }
      }
    });

    it("7. lists a reference with its stack and name, flagging an inline value", async (ctx) => {
      const f = h.fixtures.reference;
      if (!f) return ctx.skip();
      const found = (await h.source.list(future(5000))).references.find(
        (r) => r.stack === f.stack && r.name === f.name,
      );
      expect(found, "the reference fixture is listed").toBeDefined();
      if (f.inline !== undefined) expect(found?.inlineValue).toBe(f.inline);
    });

    it("8. returns the same listing twice", async () => {
      const a = await h.source.list(future(5000));
      const b = await h.source.list(future(5000));
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    });

    it("9. throws Unreachable for a deadline already past", async () => {
      await expectPortError(h.source.list(new Date(Date.now() - 1000)), "Unreachable");
    });

    it("10. maps an unreachable backend to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      await expectPortError(make().list(future(3000)), "Unreachable");
    });

    it("11. maps a refused credential to Forbidden", async (ctx) => {
      const make = h.forbidden;
      if (!make) return ctx.skip();
      await expectPortError(make().list(future(3000)), "Forbidden");
    });
  });
};
