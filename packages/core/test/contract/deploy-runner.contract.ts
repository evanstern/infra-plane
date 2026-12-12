// Contract suite for DeployRunnerPort (spec 058). Every adapter passes it: it describes itself,
// streams ordered events through `onEvent`, ends a failing deploy as a result (not a throw), makes
// each preview it declares, refuses the ones it does not, honours a deadline already past, and
// lets no string the harness names as a secret reach an event, a preview or a result.
import {
  DEPLOY_PREVIEW_KINDS,
  deployPreviewSchema,
  runnerEventSchema,
} from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type DeployPreviewKind,
  type DeployRequest,
  type DeployResult,
  type DeployRunnerPort,
  PortError,
  type PortErrorCode,
  type RunnerEvent,
} from "../../src/index.js";

export interface DeployRunnerHarness {
  readonly runner: DeployRunnerPort;
  readonly expected: {
    readonly id: string;
    readonly kind: string;
    readonly previews: readonly DeployPreviewKind[];
  };
  /** A request the runner deploys successfully. */
  readonly request: DeployRequest;
  /** A runner and request whose deploy runs and fails. */
  failing?(): { readonly runner: DeployRunnerPort; readonly request: DeployRequest };
  /** A runner, request and declared kind whose preview runs and fails. */
  failingPreview?(): {
    readonly runner: DeployRunnerPort;
    readonly request: DeployRequest;
    readonly kind: DeployPreviewKind;
  };
  /** Strings the runner was given as secrets: they must never appear in any output. */
  readonly neverContains?: readonly string[];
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

/** The kinds a runner makes itself: everything it declares but compose-diff. */
const madeByRunner = (kinds: readonly DeployPreviewKind[]): DeployPreviewKind[] =>
  kinds.filter((k) => k !== "compose-diff");

export const deployRunnerContract = (
  name: string,
  setup: () => Promise<DeployRunnerHarness>,
): void => {
  describe(`DeployRunnerPort contract: ${name}`, () => {
    let h: DeployRunnerHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    const run = async (
      runner: DeployRunnerPort,
      request: DeployRequest,
    ): Promise<{ events: RunnerEvent[]; result: DeployResult }> => {
      const events: RunnerEvent[] = [];
      const result = await runner.deploy(
        request,
        (e) => {
          events.push(e);
        },
        future(30_000),
      );
      return { events, result };
    };

    it("describes itself with an id, a kind and the previews it offers", () => {
      const d = h.runner.describe();
      expect(d.id).toBe(h.expected.id);
      expect(d.kind).toBe(h.expected.kind);
      expect([...d.previews].sort()).toEqual([...h.expected.previews].sort());
      expect(new Set(d.previews).size).toBe(d.previews.length);
      for (const k of d.previews) expect(DEPLOY_PREVIEW_KINDS).toContain(k);
    });

    it("describes the command a deploy would run, in one line without secrets", () => {
      const line = h.runner.commandLine(h.request);
      expect(line.length).toBeGreaterThan(0);
      expect(line).not.toContain("\n");
      for (const s of h.neverContains ?? []) {
        if (s.length > 0) expect(line.includes(s)).toBe(false);
      }
    });

    it("streams ordered events and ends a good deploy as succeeded", async () => {
      const { events, result } = await run(h.runner, h.request);
      expect(result.outcome).toBe("succeeded");
      expect(result.timedOut).toBe(false);
      expect(result.message.length).toBeGreaterThan(0);
      expect(events.length).toBeGreaterThan(0);
      for (const e of events) runnerEventSchema.parse(e);
      for (let i = 1; i < events.length; i++) {
        expect((events[i]?.seq ?? 0) > (events[i - 1]?.seq ?? 0)).toBe(true);
      }
    });

    it("awaits the sink before it goes on", async () => {
      let inFlight = 0;
      let overlapped = false;
      await h.runner.deploy(
        h.request,
        async () => {
          inFlight += 1;
          if (inFlight > 1) overlapped = true;
          await new Promise((r) => setTimeout(r, 2));
          inFlight -= 1;
        },
        future(30_000),
      );
      expect(overlapped).toBe(false);
    });

    it("ends a deploy that runs and fails as a failed result, with the events up to it", async () => {
      if (!h.failing) return;
      const f = h.failing();
      const { events, result } = await run(f.runner, f.request);
      expect(result.outcome).toBe("failed");
      expect(result.message.length).toBeGreaterThan(0);
      for (const e of events) runnerEventSchema.parse(e);
    });

    it("throws Unreachable when the deadline has already passed", async () => {
      await expectPortError(
        h.runner.deploy(h.request, () => undefined, new Date(Date.now() - 1000)),
        "Unreachable",
      );
      const first = madeByRunner(h.expected.previews)[0];
      if (first) {
        await expectPortError(
          h.runner.preview(h.request, first, new Date(Date.now() - 1000)),
          "Unreachable",
        );
      }
    });

    it("makes each preview it declares, except compose-diff, which the core makes", async () => {
      for (const kind of madeByRunner(h.expected.previews)) {
        const p = await h.runner.preview(h.request, kind, future(30_000));
        deployPreviewSchema.parse(p);
        expect(p.kind).toBe(kind);
        expect(p.ok).toBe(true);
        expect(p.error).toBeNull();
      }
    });

    it("refuses compose-diff and every kind it does not declare with Unsupported", async () => {
      await expectPortError(
        h.runner.preview(h.request, "compose-diff", future(30_000)),
        "Unsupported",
      );
      for (const kind of DEPLOY_PREVIEW_KINDS) {
        if (h.expected.previews.includes(kind) || kind === "compose-diff") continue;
        await expectPortError(h.runner.preview(h.request, kind, future(30_000)), "Unsupported");
      }
    });

    it("reports a preview that runs and fails as ok:false with a reason and no text", async () => {
      if (!h.failingPreview) return;
      const f = h.failingPreview();
      const p = await f.runner.preview(f.request, f.kind, future(30_000));
      deployPreviewSchema.parse(p);
      expect(p.ok).toBe(false);
      expect(p.error?.length ?? 0).toBeGreaterThan(0);
      expect(p.text).toBe("");
    });

    it("lets no secret string reach an event, a preview or a result", async () => {
      const bad = h.neverContains ?? [];
      if (bad.length === 0) return;
      const { events, result } = await run(h.runner, h.request);
      const out: unknown[] = [events, result];
      for (const kind of madeByRunner(h.expected.previews)) {
        out.push(await h.runner.preview(h.request, kind, future(30_000)));
      }
      if (h.failing) {
        const f = h.failing();
        out.push(await run(f.runner, f.request));
      }
      const text = JSON.stringify(out);
      for (const s of bad) {
        if (s.length > 0) expect(text.includes(s)).toBe(false);
      }
    });
  });
};
