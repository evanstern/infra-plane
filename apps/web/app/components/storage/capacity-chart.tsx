// The capacity chart of a share, volume or VM disk (spec 060): the samples as a solid line, the
// forecast as the same series dashed to the fill date, the total as the threshold, and the fill
// date in words. The chart block is the design system's; nothing here draws.
import type { ForecastDetail } from "@infra-plane/contracts";
import { storageChart } from "@infra-plane/contracts";
import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { forecastText, percentText } from "~/lib/storage";

export function CapacityChart({ forecast }: { forecast: ForecastDetail }) {
  const chart = storageChart(forecast);
  const last = forecast.points[forecast.points.length - 1];
  return (
    <div className="space-y-2" data-slot="capacity-chart">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge family="Capacity" state={forecast.state} />
        <span>{forecastText(forecast)}</span>
        {last ? (
          <span className="text-muted-foreground">
            {percentText(last.usedBytes, last.totalBytes)} used
          </span>
        ) : null}
      </div>
      {chart ? (
        <ChartBlock payload={chart} />
      ) : (
        <p className="text-sm text-muted-foreground">No samples have been recorded yet.</p>
      )}
      {forecast.slopeBytesPerDay !== null ? (
        <p className="text-xs text-muted-foreground">
          Linear fit over the last {forecast.windowDays} days ({forecast.samples} samples). The
          dashed line is the forecast, to the fill date or {forecast.horizonDays} days ahead.
        </p>
      ) : null}
    </div>
  );
}
