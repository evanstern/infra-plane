// guard-fake (spec 173 D2): verdicts by marker strings, for tests and the demo. A text holding a
// block marker is blocked, one holding a flag marker is flagged, anything else passes. It reads no
// network and holds no state but the calls it was asked, so a test can assert what was screened.
import type { GuardPort, GuardRequest, GuardSpan, GuardVerdict } from "@infra-plane/core";

export const FAKE_BLOCK_MARKER = "[[guard:block]]";
export const FAKE_FLAG_MARKER = "[[guard:flag]]";

export interface FakeGuardOptions {
  readonly blockMarker?: string;
  readonly flagMarker?: string;
  /** Throws this on every call, to test a failing adapter. */
  readonly failWith?: Error;
}

export interface FakeGuard extends GuardPort {
  /** Every request screened, in order. */
  readonly calls: readonly GuardRequest[];
  /** Makes every later call throw (or stop throwing, with null). */
  failWith(err: Error | null): void;
}

const spansOf = (text: string, marker: string, code: string): GuardSpan[] => {
  const spans: GuardSpan[] = [];
  for (let at = text.indexOf(marker); at !== -1; at = text.indexOf(marker, at + marker.length)) {
    spans.push({ start: at, end: at + marker.length, code });
  }
  return spans;
};

export const createFakeGuard = (options: FakeGuardOptions = {}): FakeGuard => {
  const blockMarker = options.blockMarker ?? FAKE_BLOCK_MARKER;
  const flagMarker = options.flagMarker ?? FAKE_FLAG_MARKER;
  let failure: Error | null = options.failWith ?? null;
  const calls: GuardRequest[] = [];
  return {
    calls,
    failWith(err) {
      failure = err;
    },
    async check(req): Promise<GuardVerdict> {
      calls.push(req);
      if (failure) throw failure;
      const blocked = spansOf(req.text, blockMarker, "fake-block");
      if (blocked.length > 0) {
        return {
          decision: "block",
          reasons: [{ code: "fake-block", message: "The text holds the fake block marker." }],
          spans: blocked,
          adapter: "fake",
          ms: 0,
        };
      }
      const flagged = spansOf(req.text, flagMarker, "fake-flag");
      if (flagged.length > 0) {
        return {
          decision: "flag",
          reasons: [{ code: "fake-flag", message: "The text holds the fake flag marker." }],
          spans: flagged,
          adapter: "fake",
          ms: 0,
        };
      }
      return { decision: "pass", reasons: [], spans: [], adapter: "fake", ms: 0 };
    },
  };
};
