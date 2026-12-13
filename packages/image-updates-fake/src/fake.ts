// The fake image-updates adapter (ADR-0063, spec 075): serves the findings it is given, and can be
// told to fail a read. Used by the contract suite, the service tests and the demo.
import {
  type ImageNotChecked,
  ImageRateLimitedError,
  type ImageSourceDescription,
  type ImageSourceResult,
  type ImageUpdateSourcePort,
  PortError,
  type SourceFinding,
} from "@infra-plane/core";

export type FakeImageFailure = "unreachable" | "forbidden" | "rate-limited";

export interface FakeImageSourceOptions {
  /** Clock for deadline checks; defaults to wall time at the composition root. */
  readonly clock?: () => Date;
  readonly id: string;
  readonly findings?: readonly SourceFinding[];
  /** Whether the source reports the pull request that carries an update. Default true. */
  readonly proposes?: boolean;
  readonly notChecked?: readonly ImageNotChecked[];
  readonly notComparable?: number;
}

export interface FakeImageSource extends ImageUpdateSourcePort {
  setFindings(findings: readonly SourceFinding[]): void;
  /** Makes the next read (or every one, with `sticky`) fail this way. */
  failReads(kind: FakeImageFailure, sticky?: boolean): void;
  /** How many reads were made, failed ones included. */
  reads(): number;
}

export const createFakeImageSource = (opts: FakeImageSourceOptions): FakeImageSource => {
  const clock = opts.clock ?? (() => new Date());
  let findings = [...(opts.findings ?? [])];
  let failure: { kind: FakeImageFailure; sticky: boolean } | null = null;
  let reads = 0;
  return {
    describe(): ImageSourceDescription {
      return { id: opts.id, adapter: "fake", proposes: opts.proposes ?? true };
    },
    async listFindings(deadline: Date): Promise<ImageSourceResult> {
      reads++;
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", "the deadline had passed");
      }
      if (failure) {
        const { kind, sticky } = failure;
        if (!sticky) failure = null;
        if (kind === "rate-limited")
          throw new ImageRateLimitedError("the source is rate-limited", 60);
        if (kind === "forbidden") throw new PortError("Forbidden", "the source refused the read");
        throw new PortError("Unreachable", "the source could not be reached");
      }
      return {
        findings: findings.map((f) => ({ ...f })),
        notChecked: [...(opts.notChecked ?? [])],
        notComparable: opts.notComparable ?? 0,
      };
    },
    setFindings(next) {
      findings = [...next];
    },
    failReads(kind, sticky = false) {
      failure = { kind, sticky };
    },
    reads: () => reads,
  };
};
