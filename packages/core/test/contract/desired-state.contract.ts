// Contract suite for DesiredStatePort (spec 056). Every adapter passes it. A case whose harness
// member is omitted is skipped, so a placement-only adapter skips the unit cases.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type DesiredStatePort,
  type DesiredStateRole,
  PortError,
  type PortErrorCode,
  type StackRef,
} from "../../src/index.js";

export interface DesiredStateHarness {
  /** A source holding the stacks in `expected`, and nothing else. */
  readonly port: DesiredStatePort;
  readonly expected: {
    readonly id: string;
    readonly adapter: string;
    readonly role: DesiredStateRole;
    /** Whether the adapter says which units a stack has. */
    readonly units: boolean;
    /** Every stack the source holds: host and stack, in any order. */
    readonly stacks: readonly { readonly host: string; readonly stack: string }[];
    /** One stack whose units are known, for the unit cases (adapters with `units: true`). */
    readonly withUnits?: {
      readonly host: string;
      readonly stack: string;
      readonly units: readonly { readonly name: string; readonly image: string | null }[];
    };
  };
  /**
   * A source of the same kind that holds one file that does not parse and, apart from it, the
   * stacks of `port`. Resolves to the file `list` reports and the stack that file would declare.
   */
  unreadable?(): Promise<{
    readonly port: DesiredStatePort;
    readonly file: string;
    readonly stack: { readonly host: string; readonly stack: string } | null;
  }>;
  /** A source of the same kind whose store cannot be read at all (a missing directory). */
  unreachable?(): DesiredStatePort;
  /**
   * What the source serves for `revision` and `files` (spec 058). `stack` is one it declares;
   * `older`, when it keeps history, names a revision before the current one and a file that
   * revision held with text it contained. A source with no files omits `revisions` and sets
   * `noFiles` instead.
   */
  readonly revisions?: {
    readonly stack: StackRef;
    readonly kind: "git" | "content-hash";
    readonly history: boolean;
    /** A path the current files hold, and text that file contains now. */
    readonly current: { readonly path: string; readonly contains: string };
    readonly older?: {
      readonly revision: string;
      readonly path: string;
      readonly contains: string;
      /** Text the older file must not contain (it changed since). */
      readonly notContains?: string;
    };
  };
  /** True for a source that holds no files: `revision` and `files` throw Unsupported. */
  readonly noFiles?: boolean;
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

const keyOf = (s: { host: string; stack: string }): string => `${s.host}/${s.stack}`;

export const desiredStateContract = (
  name: string,
  setup: () => Promise<DesiredStateHarness>,
): void => {
  describe(`DesiredStatePort contract: ${name}`, () => {
    let h: DesiredStateHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("describes itself with an id, an adapter, a role and whether it knows units", () => {
      const d = h.port.describe();
      expect(d.id.length).toBeGreaterThan(0);
      expect(d.adapter.length).toBeGreaterThan(0);
      expect(["declared", "on-host"]).toContain(d.role);
      expect(d).toEqual({
        id: h.expected.id,
        adapter: h.expected.adapter,
        role: h.expected.role,
        units: h.expected.units,
      });
    });

    it("lists the stacks it holds, each tagged with the source id", async () => {
      const { stacks, issues } = await h.port.list();
      expect(issues).toEqual([]);
      expect(stacks.map(keyOf).sort()).toEqual(h.expected.stacks.map(keyOf).sort());
      for (const s of stacks) {
        expect(s.sourceId).toBe(h.expected.id);
        expect(s.host.length).toBeGreaterThan(0);
        expect(s.stack.length).toBeGreaterThan(0);
      }
    });

    it("lists the same answer twice and lists each stack once", async () => {
      const a = await h.port.list();
      const b = await h.port.list();
      expect(b).toEqual(a);
      expect(new Set(a.stacks.map(keyOf)).size).toBe(a.stacks.length);
    });

    it("names each unit once per stack, with the file it is declared in", async () => {
      if (!h.expected.units) return;
      const { stacks } = await h.port.list();
      for (const s of stacks) {
        const names = s.units.map((u) => u.name);
        expect(new Set(names).size).toBe(names.length);
        for (const u of s.units) {
          expect(u.name.length).toBeGreaterThan(0);
          expect(u.file.length).toBeGreaterThan(0);
          expect(u.line === null || u.line >= 1).toBe(true);
        }
      }
    });

    it("reports the units and images of a known stack", async () => {
      const w = h.expected.withUnits;
      if (!w) return;
      const { stacks } = await h.port.list();
      const s = stacks.find((x) => keyOf(x) === keyOf(w));
      expect(s).toBeDefined();
      expect(
        [...(s?.units ?? [])].map((u) => ({ name: u.name, image: u.image })).sort(byName),
      ).toEqual([...w.units].sort(byName));
    });

    it("reports a file that does not parse and still serves the rest", async () => {
      if (!h.unreadable) return;
      const u = await h.unreadable();
      const { stacks, issues } = await u.port.list();
      expect(issues.length).toBeGreaterThan(0);
      const issue = issues.find((i) => i.file === u.file);
      expect(issue).toBeDefined();
      expect(issue?.message.length).toBeGreaterThan(0);
      if (u.stack) {
        expect(issue?.host).toBe(u.stack.host);
        expect(issue?.stack).toBe(u.stack.stack);
        expect(stacks.map(keyOf)).not.toContain(keyOf(u.stack));
      }
      for (const e of h.expected.stacks) expect(stacks.map(keyOf)).toContain(keyOf(e));
    });

    it("throws Unreachable when the source cannot be read at all", async () => {
      if (!h.unreachable) return;
      await expectPortError(h.unreachable().list(), "Unreachable");
    });

    it("names the stack's current revision, the same on every read", async () => {
      const r = h.revisions;
      if (!r) return;
      const a = await h.port.revision(r.stack);
      const b = await h.port.revision(r.stack);
      expect(a.revision.length).toBeGreaterThan(0);
      expect(b).toEqual(a);
      expect(a.kind).toBe(r.kind);
      expect(a.history).toBe(r.history);
    });

    it("serves the stack's declared files at the current revision, sorted by path", async () => {
      const r = h.revisions;
      if (!r) return;
      const { revision } = await h.port.revision(r.stack);
      const files = await h.port.files(r.stack, revision);
      expect(files.length).toBeGreaterThan(0);
      const paths = files.map((f) => f.path);
      expect(paths).toEqual([...paths].sort());
      expect(new Set(paths).size).toBe(paths.length);
      const hit = files.find((f) => f.path === r.current.path);
      expect(hit?.content).toContain(r.current.contains);
      expect(await h.port.files(r.stack, revision)).toEqual(files);
    });

    it("serves an older revision's files when it keeps history, and says so when it does not", async () => {
      const r = h.revisions;
      if (!r) return;
      if (r.history && r.older) {
        const files = await h.port.files(r.stack, r.older.revision);
        const hit = files.find((f) => f.path === r.older?.path);
        expect(hit?.content).toContain(r.older.contains);
        if (r.older.notContains) expect(hit?.content).not.toContain(r.older.notContains);
        const { revision } = await h.port.revision(r.stack);
        expect(revision).not.toBe(r.older.revision);
      } else if (!r.history) {
        await expectPortError(h.port.files(r.stack, "0".repeat(40)), "Unsupported");
      }
    });

    it("throws NotFound for an unknown stack, and for an unknown revision of one with history", async () => {
      const r = h.revisions;
      if (!r) return;
      const none = { host: "no-such-host", stack: "no-such-stack" };
      await expectPortError(h.port.revision(none), "NotFound");
      await expectPortError(h.port.files(none, "x"), "NotFound");
      if (r.history) {
        await expectPortError(h.port.files(r.stack, "0".repeat(40)), "NotFound");
      }
    });

    it("throws Unsupported for revision and files when the source holds no files", async () => {
      if (!h.noFiles) return;
      const stack = h.expected.stacks[0];
      if (!stack) return;
      await expectPortError(h.port.revision(stack), "Unsupported");
      await expectPortError(h.port.files(stack, "x"), "Unsupported");
    });
  });
};

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);
