import type { PlanDetailView as PlanDetail } from "@infra-plane/contracts";
import { stepLabelOf } from "../../lib/step-labels";
import type { LogLine } from "./log-stream";

/**
 * The figure a task's own log reports for its running step, as a whole percent: the last line shaped
 * like a Proxmox task's "INFO:  45% (14.4 GiB of 32.0 GiB) in 1m 2s". A line that only mentions a
 * percent in prose ("disk 90% full") is not a figure. Null when the log reports none: no figure is
 * ever invented (spec 148).
 */
export function percentOfLog(lines: readonly LogLine[]): number | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^(?:INFO:\s*)?(\d{1,3})%\s*\(/.exec(lines[i]?.text ?? "");
    if (m?.[1] !== undefined) {
      const n = Number(m[1]);
      return n <= 100 ? n : null;
    }
  }
  return null;
}

/** Elapsed time in words: "42 s", "2 min 10 s", "1 h 5 min". */
export function elapsedText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min ${seconds % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** The step a running plan is on: the one running, else the first not yet finished. */
export function currentStepOf(plan: PlanDetail): PlanDetail["steps"][number] | null {
  return (
    plan.steps.find((s) => s.status === "running") ??
    plan.steps.find((s) => s.status === "pending") ??
    null
  );
}

/**
 * The progress line of a running plan: "Step 3 of 5 · <step> · 2 min 10 s". A bar is drawn only
 * when the running step's own log reports a percentage; otherwise the line is elapsed time only.
 */
export function PlanProgress({
  plan,
  nowMs,
  lines,
}: {
  plan: PlanDetail;
  nowMs: number;
  lines: readonly LogLine[];
}) {
  const step = currentStepOf(plan);
  if (plan.status !== "applying" || !step) return null;
  const elapsed =
    step.startedAt && nowMs > 0
      ? elapsedText(Math.max(0, Math.round((nowMs - Date.parse(step.startedAt)) / 1000)))
      : null;
  const percent = percentOfLog(lines.filter((l) => l.step === step.index));
  const label = `Step ${step.index + 1} of ${plan.steps.length} · ${stepLabelOf(step.kind)}`;
  return (
    <div data-slot="plan-progress" className="flex flex-col gap-1.5">
      <p className="m-0 flex flex-wrap gap-x-2 text-sm">
        <span className="font-semibold">{label}</span>
        {elapsed ? <span className="text-fg-muted">{elapsed}</span> : null}
      </p>
      {percent !== null ? (
        <div
          role="progressbar"
          aria-label={`${stepLabelOf(step.kind)}: ${percent}% done`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-1.5 w-full overflow-hidden rounded-full bg-bg-sunken"
        >
          <div className="h-full bg-ic-accent" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
    </div>
  );
}
