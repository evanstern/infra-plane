// The job registry (spec 047 D4): what a schedule can run. A slice adds a job kind with one module
// and one line in JOB_KINDS. The effect class is read or record only: a change never runs from a
// schedule, and the registry refuses a kind that says otherwise when it is built.
import { digestWeekly } from "./jobs/digest-weekly.js";
import { sourcesCheck } from "./jobs/sources-check.js";

export * from "./job-types.js";

import {
  DEFAULT_JOB_TIMEOUT_MS,
  JOB_EFFECTS,
  type JobKind,
  type JobServices,
  type SourceProbe,
} from "./job-types.js";

export interface ResolvedJobKind extends JobKind {
  readonly timeoutMs: number;
}

export const JOB_KINDS: readonly JobKind[] = [sourcesCheck, digestWeekly];

export interface JobRegistryOptions {
  /** Defaults to JOB_KINDS; a slice (or a test) passes its own list. */
  readonly kinds?: readonly JobKind[];
  readonly sources: readonly SourceProbe[];
  /** Services some kinds need (spec 054); a kind that needs one absent fails its run. */
  readonly services?: JobServices;
}

export interface JobRegistry {
  list(): readonly ResolvedJobKind[];
  get(id: string): ResolvedJobKind | undefined;
  /** What every job run is given besides the clock and deadline. */
  readonly context: {
    readonly sources: readonly SourceProbe[];
    readonly services: JobServices;
  };
}

/** Throws at startup for a kind whose effect is not read or record, or for a duplicate id. */
export const createJobRegistry = (opts: JobRegistryOptions): JobRegistry => {
  const byId = new Map<string, ResolvedJobKind>();
  for (const kind of opts.kinds ?? JOB_KINDS) {
    if (!(JOB_EFFECTS as readonly unknown[]).includes(kind.effect)) {
      throw new Error(
        `job kind "${kind.id}" declares effect "${String(kind.effect)}"; a schedule runs only read or record jobs`,
      );
    }
    if (byId.has(kind.id)) throw new Error(`duplicate job kind "${kind.id}"`);
    byId.set(kind.id, { ...kind, timeoutMs: kind.timeoutMs ?? DEFAULT_JOB_TIMEOUT_MS });
  }
  return {
    list: () => [...byId.values()],
    get: (id) => byId.get(id),
    context: { sources: opts.sources, services: opts.services ?? {} },
  };
};
