// Job kind types shared by the registry and the job modules (kept apart to avoid an import cycle).
import type { z } from "zod";

export const DEFAULT_JOB_TIMEOUT_MS = 600_000;

export const JOB_EFFECTS = ["read", "record"] as const;
export type JobEffect = (typeof JOB_EFFECTS)[number];

/** One configured source the job may probe; `probe` rejects when the source does not answer. */
export interface SourceProbe {
  readonly name: string;
  probe(deadline: Date): Promise<unknown>;
}

export type JobRow = Readonly<Record<string, string | number | boolean | null>>;

export interface JobResult {
  readonly outcome: "succeeded" | "failed";
  /** One line, no secret values, no URLs or hosts. */
  readonly summary: string;
  readonly rows?: readonly JobRow[];
}

export interface JobContext {
  readonly now: Date;
  readonly deadline: Date;
  /** Aborted when the run times out. */
  readonly signal: AbortSignal;
  readonly clock: () => Date;
  readonly sources: readonly SourceProbe[];
}

export interface JobKind<I = unknown> {
  readonly id: string;
  readonly title: string;
  readonly input: z.ZodType<I>;
  /** Defaults to ten minutes. */
  readonly timeoutMs?: number;
  readonly effect: JobEffect;
  run(ctx: JobContext, input: I): Promise<JobResult>;
}

/** Erases the input type so kinds with different inputs sit in one list. */
export const defineJob = <I>(kind: JobKind<I>): JobKind => kind as unknown as JobKind;
