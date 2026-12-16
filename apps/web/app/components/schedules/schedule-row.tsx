import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { formatTime } from "@infra-plane/ui/lib/format";
import { ChevronRight, Ellipsis, Pause, Pencil, Play, Trash2, Zap } from "lucide-react";
import type { Schedule } from "~/lib/api";
import { scheduleDomId } from "~/lib/schedules";
import { RunList } from "./run-list";

export type RowAction = "edit" | "pause" | "resume" | "run" | "delete";

/**
 * One schedule (SPEC 10, spec 047 D10, spec 150): one line with the title (job title under it),
 * cadence in words, next run, and the last run's Step pill with its time. The whole line is the
 * toggle that opens the last runs in place. One visible button (Run now, or Resume when paused)
 * and a menu with Edit, Pause and Delete. A paused schedule shows the word Paused in muted text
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

  return (
    <li id={scheduleDomId(s.id)} className="grid gap-3 border-b px-4 py-3 target:bg-bg-sunken">
      <div className="relative flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* The toggle spans the whole line; the buttons sit above it. */}
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={regionId}
          aria-label={`${expanded ? "Hide" : "Show"} runs, ${s.title}`}
          onClick={onToggle}
          className="absolute -inset-x-2 -inset-y-1.5 rounded-md outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <div className="pointer-events-none relative flex min-w-0 flex-1 basis-full items-center gap-3 tree:basis-0">
          <ChevronRight
            aria-hidden
            className={`size-4 shrink-0 text-fg-muted transition-transform ${expanded ? "rotate-90" : ""}`}
          />
          <div className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-1 tree:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1.4fr)]">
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
                  {lastAt ? (
                    <span className="text-xs text-fg-muted">{formatTime(lastAt)}</span>
                  ) : null}
                </>
              ) : (
                <span className="text-fg-muted">Never run</span>
              )}
            </div>
          </div>
        </div>
        <div className="relative ml-auto flex items-center gap-1 pl-7 tree:pl-0">
          {s.enabled ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Run now, ${s.title}`}
              onClick={() => onAction("run")}
            >
              <Zap aria-hidden />
              Run now
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Resume, ${s.title}`}
              onClick={() => onAction("resume")}
            >
              <Play aria-hidden />
              Resume
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                disabled={busy}
                aria-label={`More actions, ${s.title}`}
              >
                <Ellipsis aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => onAction("edit")}>
                <Pencil aria-hidden className="size-4" />
                Edit
              </DropdownMenuItem>
              {s.enabled ? (
                <DropdownMenuItem onSelect={() => onAction("pause")}>
                  <Pause aria-hidden className="size-4" />
                  Pause
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                className="text-fg-danger data-[highlighted]:text-fg-danger"
                onSelect={() => onAction("delete")}
              >
                <Trash2 aria-hidden className="size-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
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
