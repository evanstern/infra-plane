// Contract suite for MediaServerPort (ADR-0034, spec 062). A case whose fixture the harness omits
// is skipped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type MediaServerPort, PortError, type PortErrorCode } from "../../src/index.js";

export interface MediaServerFixtures {
  /** What `listTranscodes` must return for the harness's server. */
  readonly transcodes: { readonly count: number; readonly software: number };
}

export interface MediaServerHarness {
  readonly server: MediaServerPort;
  readonly fixtures: MediaServerFixtures;
  /** A server of the same kind that is up and has no transcodes running. */
  idle?(): MediaServerPort;
  /** A server of the same kind that cannot be reached. */
  unreachable?(): MediaServerPort;
  /** A server of the same kind whose credential is refused. */
  forbidden?(): MediaServerPort;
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

export const mediaServerContract = (
  name: string,
  setup: () => Promise<MediaServerHarness>,
): void => {
  describe(`MediaServerPort contract: ${name}`, () => {
    let h: MediaServerHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("names the server and its kind", () => {
      expect(h.server.name.length).toBeGreaterThan(0);
      expect(h.server.kind.length).toBeGreaterThan(0);
    });

    it("lists transcodes with well-formed fields", async () => {
      const list = await h.server.listTranscodes(future(5_000));
      expect(list).toHaveLength(h.fixtures.transcodes.count);
      for (const t of list) {
        expect(t.client.length).toBeGreaterThan(0);
        expect(t.at).toBeInstanceOf(Date);
        if (t.videoCodec !== null) expect(t.videoCodec.length).toBeGreaterThan(0);
        expect([true, false, null]).toContain(t.hardware);
      }
      expect(list.filter((t) => t.hardware === false)).toHaveLength(h.fixtures.transcodes.software);
    });

    it("lists nothing when nothing is transcoding", async (ctx) => {
      if (!h.idle) ctx.skip();
      expect(await h.idle?.().listTranscodes(future(5_000))).toEqual([]);
    });

    it("a deadline already past throws Unreachable", async () => {
      await expectPortError(h.server.listTranscodes(new Date(Date.now() - 1)), "Unreachable");
    });

    it("an unreachable server throws Unreachable", async (ctx) => {
      if (!h.unreachable) ctx.skip();
      await expectPortError(
        h.unreachable?.().listTranscodes(future(5_000)) ?? Promise.resolve(),
        "Unreachable",
      );
    });

    it("a refused credential throws Forbidden", async (ctx) => {
      if (!h.forbidden) ctx.skip();
      await expectPortError(
        h.forbidden?.().listTranscodes(future(5_000)) ?? Promise.resolve(),
        "Forbidden",
      );
    });
  });
};
