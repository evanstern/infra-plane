// `learned { container | host | entity, signal, weeks, dropPct, sustain, minHistory, floorPct,
// push }` (spec 130, ADR-0121): a subject much quieter than it usually is at this hour of the
// week. The baseline of an hour is the median of that hour of the week over up to `weeks` past
// weeks, in the configured time zone. Down when each of the last `sustain` hours is under
// `dropPct` percent of its baseline and those baselines are above `floorPct`.
//
// Silent (never up) until `minHistory` of history exists, when the history source cannot be read,
// and when an hour in the window has no reading. A baseline hour under `floorPct` is too quiet to
// judge and reads as up; a workload that is not running is not a drop (as for `activity`).
import type { DetectorBaselineView, DetectorConfig } from "@infra-plane/contracts";
import { learnedDetectorSchema, parseDurationSec } from "@infra-plane/contracts";
import { type HistorySignal, HOUR_MS } from "../../../ports/metrics-history.js";
import { baselineAt, median, weekHourOf, weekSpanLabel } from "../../history/week.js";
import type { DetectorDeps, DetectorKind, DetectorResult } from "../kinds.js";
import { type ActivitySubject, activitySubjectOf } from "./activity.js";

type LearnedConfig = Extract<DetectorConfig, { kind: "learned" }>;

export interface LearnedSubject {
  /** `container:<host>/<name>`, `workload:<host>/<id>`, `host:<name>`, `vm:<id>`, `node:<name>` or an entity. */
  readonly key: string;
  readonly type: ActivitySubject["type"] | "vm" | "node" | "entity";
}

/** What a learned detector watches, or null when its declaration names nothing readable. */
export const learnedSubjectOf = (c: {
  readonly container?: string | undefined;
  readonly host?: string | undefined;
  readonly entity?: string | undefined;
  readonly signal?: "cpu" | "events" | undefined;
}): LearnedSubject | null => {
  const a = activitySubjectOf(c);
  if (a) return { key: a.key, type: a.type };
  const e = c.entity;
  if (e === undefined) return null;
  if (/^vm:\d+$/.test(e)) return { key: e, type: "vm" };
  if (/^node:.+$/.test(e)) return { key: e, type: "node" };
  return c.signal === "events" ? { key: e, type: "entity" } : null;
};

export const learnedSignalOf = (c: {
  readonly signal?: "cpu" | "events" | undefined;
  readonly event?: string | undefined;
}): HistorySignal => (c.signal === "events" && c.event ? `events:${c.event}` : "cpu");

const fmt = (n: number): string => String(Math.round(n * 10) / 10);
const unitOf = (signal: HistorySignal): string => (signal === "cpu" ? "%" : " per hour");
const num = (n: number, signal: HistorySignal): string => `${fmt(n)}${unitOf(signal)}`;

/** The window a learned detector reads: whole hours up to the current hour, `weeks` back, plus slack. */
export const learnedWindow = (now: Date, weeks: number): { from: Date; to: Date } => {
  const to = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
  return { from: new Date(to.getTime() - weeks * 7 * 24 * HOUR_MS - 2 * HOUR_MS), to };
};

export interface LearnedAnalysis {
  readonly result: DetectorResult;
  readonly baseline: Omit<DetectorBaselineView, "detector" | "params" | "state" | "reason">;
}

/** Evaluates a learned detector and builds the baseline view from the same reading. */
export const analyseLearned = async (
  c: LearnedConfig,
  deps: DetectorDeps,
): Promise<LearnedAnalysis> => {
  const signal = learnedSignalOf(c);
  const base = {
    source: null as string | null,
    signal,
    unit: signal === "cpu" ? "%" : "per hour",
    timeZone: deps.timeZone,
    collecting: null as DetectorBaselineView["collecting"],
    byHourOfWeek: [] as DetectorBaselineView["byHourOfWeek"],
    recent: [] as DetectorBaselineView["recent"],
  };
  const out = (result: DetectorResult, extra: Partial<typeof base> = {}): LearnedAnalysis => ({
    result: { ...result, source: extra.source ?? base.source },
    baseline: { ...base, ...extra },
  });
  const silent = (reason: string, extra: Partial<typeof base> = {}) =>
    out({ state: "silent", reason, since: null }, extra);

  const subject = learnedSubjectOf(c);
  if (!subject) {
    return silent(
      `Cannot read history for ${c.entity ?? "this subject"}: name a VM, node, host, container or workload`,
    );
  }
  const weeks = c.weeks;
  const { from, to } = learnedWindow(deps.now, weeks);
  const read = await deps.history(subject.key, signal, from, to);
  if (!read.ok) return silent(`History could not be read: ${read.reason}`, { source: read.source });
  const source = read.source;

  const values = new Map<number, number>();
  for (const p of read.points) {
    if (p.value !== null && Number.isFinite(p.value)) values.set(p.hour.getTime(), p.value);
  }
  const byHourOfWeek = ((): DetectorBaselineView["byHourOfWeek"] => {
    const buckets = new Map<number, number[]>();
    for (const [t, v] of values) {
      const wh = weekHourOf(new Date(t), deps.timeZone);
      buckets.set(wh, [...(buckets.get(wh) ?? []), v]);
    }
    return Array.from({ length: 168 }, (_, weekHour) => ({
      weekHour,
      value: median(buckets.get(weekHour) ?? []),
    }));
  })();
  const recent = Array.from({ length: 24 }, (_, i): DetectorBaselineView["recent"][number] => {
    const t = to.getTime() - (24 - i) * HOUR_MS;
    return {
      hour: new Date(t).toISOString(),
      value: values.get(t) ?? null,
      baseline: baselineAt(values, new Date(t), weeks, deps.timeZone),
    };
  });
  const seen = { source, byHourOfWeek, recent };

  const oldest = Math.min(...values.keys());
  const needSec = parseDurationSec(c.minHistory) ?? 0;
  const needDays = needSec / 86_400;
  if (values.size === 0 || deps.now.getTime() - oldest < needSec * 1000) {
    const haveDays = values.size === 0 ? 0 : Math.floor((deps.now.getTime() - oldest) / 86_400_000);
    return silent(`Collecting: ${haveDays} of ${fmt(needDays)} days of history`, {
      ...seen,
      collecting: { haveDays, needDays },
    });
  }

  const sustain = Math.round((parseDurationSec(c.sustain) ?? 7200) / 3600);
  const hours = Array.from({ length: sustain }, (_, i) => to.getTime() - (sustain - i) * HOUR_MS);
  const first = new Date(hours[0] as number);
  const span = weekSpanLabel(weekHourOf(first, deps.timeZone), sustain);
  const cur: number[] = [];
  const bases: number[] = [];
  for (const t of hours) {
    const v = values.get(t);
    const b = baselineAt(values, new Date(t), weeks, deps.timeZone);
    if (v === undefined) return silent(`No reading for ${span}`, seen);
    if (b === null) return silent(`No baseline yet for ${span}`, seen);
    cur.push(v);
    bases.push(b);
  }
  const sum = (a: readonly number[]) => a.reduce((x, y) => x + y, 0);
  const usual = sum(bases) / sustain;
  const now = sum(cur) / sustain;
  if (bases.some((b) => b <= c.floorPct)) {
    return out(
      {
        state: "up",
        reason: `Baseline for ${span} is too quiet to judge (usual ${num(usual, signal)}, floor ${num(c.floorPct, signal)})`,
        since: null,
      },
      seen,
    );
  }
  const dropped = cur.every((v, i) => v < ((bases[i] as number) * c.dropPct) / 100);
  if (!dropped) {
    return out(
      {
        state: "up",
        reason: `Activity ${Math.round((now / usual) * 100)}% of usual for ${span} (usual ${num(usual, signal)}, now ${num(now, signal)})`,
        since: null,
      },
      seen,
    );
  }
  if (subject.type === "container" || subject.type === "workload") {
    const running = deps.workloadState(subject.key);
    if (running === "unknown") {
      return silent("The runtime state of the workload is not known", seen);
    }
    if (running === "not-running") {
      return out({ state: "up", reason: "Not running, so not a drop", since: null }, seen);
    }
  }
  return out(
    {
      state: "down",
      reason: `Activity ${Math.round((now / usual) * 100)}% of usual for ${span} (usual ${num(usual, signal)}, now ${num(now, signal)})`,
      since: first,
    },
    seen,
  );
};

export const learnedKind: DetectorKind<"learned"> = {
  kind: "learned",
  schema: learnedDetectorSchema,
  params: (c) => ({
    ...(c.container !== undefined ? { container: c.container } : {}),
    ...(c.host !== undefined ? { host: c.host } : {}),
    signal: c.signal,
    ...(c.event !== undefined ? { event: c.event } : {}),
    weeks: c.weeks,
    dropPct: c.dropPct,
    sustain: c.sustain,
    minHistory: c.minHistory,
    floorPct: c.floorPct,
    push: c.push,
  }),
  async evaluate(c, deps) {
    return (await analyseLearned(c, deps)).result;
  },
};
