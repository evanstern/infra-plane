import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatTime } from "@infra-plane/ui/lib/format";
import { ChevronRight, Pause, Pencil, Play, Trash2, Zap } from "lucide-react";
import type { Schedule } from "~/lib/api";
import { scheduleDomId } from "~/lib/schedules";
import { RunList } from "./run-list";

export type RowAction = "edit" | "pause" | "resume" | "run" | "delete";

/**
 * One schedule (SPEC 10, spec 047 D10): title, job kind, cadence in words, next run, the last run's
 * Step pill with its time, and the actions. A paused schedule shows the word Paused in muted text
 * with the Pause icon, never a pill. The row's `id` is the anchor the Inbox item links to.
 */
export function ScheduleRow({
  schedule: s,
  jobTitle,
  expanded,
  busy,
  onToggle,
  onAction,
  children,
}: {
  schedule: Schedule;
  jobTitle: string;
  expanded: boolean;
  busy: boolean;
  onToggle: () => void;
  onAction: (action: RowAction) => void;
  /** The edit form, shown under the row's summary. */
  children?: React.ReactNode;
}) {
  const last = s.lastRun;
  const lastAt = last ? (last.finishedAt ?? last.startedAt ?? last.scheduledFor) : null;
  const regionId = `${scheduleDomId(s.id)}-runs`;
  const act = (action: RowAction, label: string, icon: React.ReactNode) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      aria-label={`${label}, ${s.title}`}
      onClick={() => onAction(action)}
    >
      {icon}
      {label}
    </Button>
  );

  return (
    <li id={scheduleDomId(s.id)} className="grid gap-3 border-b px-4 py-3 target:bg-bg-sunken">
      <div className="grid gap-3 tree:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1.4fr)]">
        <div className="min-w-0">
          <h3 className="text-base font-semibold [overflow-wrap:anywhere]">{s.title}</h3>
          <p className="text-sm text-fg-muted">{jobTitle}</p>
        </div>
        <p className="text-sm">{s.cadenceText}</p>
        <div className="text-sm">
          {s.enabled ? (
            <span>Next run {formatTime(s.nextRunAt)}</span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Pause aria-hidden className="size-3.5 text-fg-muted" />
              <span className="text-fg-muted">Paused</span>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {last ? (
            <>
              <StatusBadge family="Step" state={last.state} />
              {lastAt ? <span className="text-xs text-fg-muted">{formatTime(lastAt)}</span> : null}
            </>
          ) : (
            <span className="text-fg-muted">Never run</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={expanded}
          aria-controls={regionId}
          aria-label={`${expanded ? "Hide" : "Show"} runs, ${s.title}`}
          onClick={onToggle}
        >
          <ChevronRight aria-hidden className={expanded ? "rotate-90" : undefined} />
          Runs
        </Button>
        {act("edit", "Edit", <Pencil aria-hidden />)}
        {s.enabled
          ? act("pause", "Pause", <Pause aria-hidden />)
          : act("resume", "Resume", <Play aria-hidden />)}
        {act("run", "Run now", <Zap aria-hidden />)}
        {act("delete", "Delete", <Trash2 aria-hidden />)}
      </div>

      {children}

      {expanded ? (
        <div id={regionId} className="grid gap-2">
          <RunList scheduleId={s.id} version={`${last?.id ?? ""}:${last?.state ?? ""}`} />
        </div>
      ) : null}
    </li>
  );
}
