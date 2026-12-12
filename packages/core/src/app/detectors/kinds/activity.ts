// `activity { container | host | entity, metric: cpu, floorPct, window }` (research R6): a subject
// that is up but doing nothing. Down when the window is full, every sample in it is below the
// floor and the runtime says the workload is running. Silent while the window is still filling,
// when the metric is absent, or when the runtime state is not known. A workload that is not
// running is not idle: it is up as far as this detector is concerned (spec US4.2).
import { activityDetectorSchema, parseDurationSec } from "@infra-plane/contracts";
import type { DetectorKind } from "../kinds.js";
import { spanText } from "./time.js";

export interface ActivitySubject {
  /** `container:<host>/<name>`, `workload:<host>/<id>` or `host:<name>`. */
  readonly key: string;
  readonly type: "container" | "workload" | "host";
  readonly host: string;
  /** The container name, the workload id, or the host name. */
  readonly name: string;
}

/** What an activity detector watches, or null when its declaration names nothing sampleable. */
export const activitySubjectOf = (c: {
  readonly container?: string | undefined;
  readonly host?: string | undefined;
  readonly entity?: string | undefined;
}): ActivitySubject | null => {
  if (c.container !== undefined) {
    const slash = c.container.indexOf("/");
    if (slash <= 0 || slash === c.container.length - 1) return null;
    const host = c.container.slice(0, slash);
    const name = c.container.slice(slash + 1);
    return { key: `container:${host}/${name}`, type: "container", host, name };
  }
  if (c.host !== undefined)
    return { key: `host:${c.host}`, type: "host", host: c.host, name: c.host };
  const e = c.entity;
  if (e === undefined) return null;
  const host = /^host:(.+)$/.exec(e);
  if (host?.[1]) return { key: e, type: "host", host: host[1], name: host[1] };
  const w = /^workload:([^/]+)\/(.+)$/.exec(e);
  if (w?.[1] && w[2]) return { key: e, type: "workload", host: w[1], name: w[2] };
  return null;
};

export const activityKind: DetectorKind<"activity"> = {
  kind: "activity",
  schema: activityDetectorSchema,
  params: (c) => ({
    ...(c.container !== undefined ? { container: c.container } : {}),
    ...(c.host !== undefined ? { host: c.host } : {}),
    metric: c.metric,
    floorPct: c.floorPct,
    window: c.window,
  }),

  async evaluate(c, deps) {
    const subject = activitySubjectOf(c);
    if (!subject) {
      return {
        state: "silent",
        reason: `Cannot sample ${c.entity ?? "this subject"}: name a container, a host or a workload`,
        since: null,
      };
    }
    const windowSec = parseDurationSec(c.window) ?? 0;
    const windowMs = windowSec * 1000;
    const samples = deps.samples(subject.key);
    const oldest = samples[0];
    if (!oldest) return { state: "silent", reason: "Collecting: no sample yet", since: null };
    const latest = samples[samples.length - 1] ?? oldest;
    if (latest.pct === null) {
      return { state: "silent", reason: "The metrics source does not report CPU", since: null };
    }
    const age = deps.now.getTime() - oldest.at.getTime();
    if (age < windowMs || samples.length < 2) {
      return {
        state: "silent",
        reason: `Collecting: ${spanText(age / 1000)} of ${spanText(windowSec)}`,
        since: null,
      };
    }
    const inWindow = samples.filter((s) => deps.now.getTime() - s.at.getTime() <= windowMs);
    if (inWindow.some((s) => s.pct === null)) {
      return { state: "silent", reason: "A sample in the window did not report CPU", since: null };
    }
    const busy = [...inWindow].reverse().find((s) => (s.pct ?? 0) >= c.floorPct);
    if (busy) {
      return {
        state: "up",
        reason: `CPU at ${busy.pct}% (floor ${c.floorPct}%)`,
        since: busy.at,
      };
    }
    const running = subject.type === "host" ? "running" : deps.workloadState(subject.key);
    if (running === "unknown") {
      return {
        state: "silent",
        reason: "The runtime state of the workload is not known",
        since: null,
      };
    }
    if (running === "not-running") {
      return { state: "up", reason: "Not running, so not idle", since: null };
    }
    return {
      state: "down",
      reason: `Idle for ${spanText(windowSec)} (CPU below ${c.floorPct}%)`,
      since: inWindow[0]?.at ?? null,
    };
  },
};
