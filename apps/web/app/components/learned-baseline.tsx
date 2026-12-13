// A learned detector's last 24 hours against its baseline, and where the history came from
// (spec 130 R7). Shown under the detector's row in Settings and in the Health report.
import type { DetectorBaselineView, DetectorView } from "@infra-plane/contracts";
import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
import { useEffect, useState } from "react";
import {
  baselineCaption,
  baselineChart,
  getDetectorBaseline,
  getLearnedDetectors,
} from "~/lib/detector-baseline";

export function LearnedBaseline({
  name,
  entity,
  read = getDetectorBaseline,
}: {
  name: string;
  entity: string | null;
  read?: typeof getDetectorBaseline;
}) {
  const [view, setView] = useState<DetectorBaselineView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    read(name, entity).then(
      (v) => {
        if (!cancelled) setView(v);
      },
      (e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Unexpected error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [name, entity, read]);
  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Could not read the baseline of {name}. {error}
      </p>
    );
  }
  if (!view) return null;
  const chart = baselineChart(view);
  return (
    <section aria-label={`Baseline of ${name}`} className="space-y-1" data-slot="learned-baseline">
      {chart ? (
        <ChartBlock payload={chart} axis="time" />
      ) : (
        <p className="text-sm text-muted-foreground">No history has been read yet.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {baselineCaption(view)} Times in UTC; the baseline follows the hour of the week in{" "}
        {view.timeZone}.
      </p>
    </section>
  );
}

/** The learned detectors by name, or an empty map while loading or when there are none. */
export function useLearnedDetectors(): ReadonlyMap<string, DetectorView> {
  const [byName, setByName] = useState<ReadonlyMap<string, DetectorView>>(new Map());
  useEffect(() => {
    let cancelled = false;
    getLearnedDetectors().then(
      (all) => {
        if (!cancelled) setByName(new Map(all.map((d) => [d.name, d])));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return byName;
}
