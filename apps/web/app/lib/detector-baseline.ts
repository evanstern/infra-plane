// A learned detector's baseline (spec 130): the reads and the chart the Settings row and the Health
// report draw. The chart is the design system's two-series line (last 24 hours, and what is usual
// for each of those hours); nothing here draws.
import {
  type ChartPayload,
  type DetectorBaselineView,
  type DetectorView,
  detectorBaselineViewSchema,
  detectorViewSchema,
} from "@infra-plane/contracts";
import { ApiError, request } from "~/lib/api";

/** GET /api/alerts/detectors/:name/baseline; `entity` is the detector's own, which scopes the read. */
export const getDetectorBaseline = (
  name: string,
  entity: string | null,
): Promise<DetectorBaselineView> =>
  request(
    `/api/alerts/detectors/${encodeURIComponent(name)}/baseline${
      entity ? `?entity=${encodeURIComponent(entity)}` : ""
    }`,
    null,
    detectorBaselineViewSchema,
  );

let learnedCache: { at: number; read: Promise<readonly DetectorView[]> } | null = null;
const CACHE_MS = 30_000;

/**
 * The learned detectors, from GET /api/alerts/detectors, read once per half minute however many
 * rows ask. An absent feature (404) or an unreadable list is no learned detectors.
 */
export const getLearnedDetectors = (): Promise<readonly DetectorView[]> => {
  const now = Date.now();
  if (learnedCache && now - learnedCache.at < CACHE_MS) return learnedCache.read;
  const read = request("/api/alerts/detectors", null, detectorViewSchema.array()).then(
    (all) => all.filter((d) => d.kind === "learned"),
    (e: unknown) => {
      if (e instanceof ApiError) return [];
      throw e;
    },
  );
  learnedCache = { at: now, read };
  return read;
};

/** Forgets the cached list (tests). */
export const resetLearnedDetectors = (): void => {
  learnedCache = null;
};

const round = (v: number): number => Math.round(v * 10) / 10;

/** The two-series chart of the last 24 hours against the baseline; null when nothing is known yet. */
export function baselineChart(view: DetectorBaselineView): ChartPayload | null {
  const now = view.recent.flatMap((h) =>
    h.value === null ? [] : [{ t: h.hour, v: round(h.value) }],
  );
  const usual = view.recent.flatMap((h) =>
    h.baseline === null ? [] : [{ t: h.hour, v: round(h.baseline) }],
  );
  if (now.length === 0 && usual.length === 0) return null;
  const unit = view.unit === "%" ? "%" : "per hour";
  const last = now.at(-1);
  return {
    series: [
      { label: "Last 24 hours", points: now },
      { label: "Usual for the hour", points: usual },
    ],
    threshold: null,
    unit,
    lastValueText: last ? `${last.v} ${unit}` : "no data",
    table: {
      columns: [
        { key: "t", label: "Hour (UTC)", type: "time" },
        { key: "s0", label: "Last 24 hours", type: "number" },
        { key: "s1", label: "Usual for the hour", type: "number" },
      ],
      rows: view.recent.map((h) => ({
        t: h.hour,
        s0: h.value === null ? null : round(h.value),
        s1: h.baseline === null ? null : round(h.baseline),
      })),
    },
  };
}

/** Where the history came from and, while collecting, how far along it is. */
export function baselineCaption(view: DetectorBaselineView): string {
  const from = view.source
    ? `History from ${view.source}.`
    : "No history source serves this detector.";
  return view.collecting
    ? `${from} Collecting: ${view.collecting.haveDays} of ${view.collecting.needDays} days.`
    : from;
}
