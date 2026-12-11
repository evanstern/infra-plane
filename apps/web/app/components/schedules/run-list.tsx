import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { getScheduleRuns, type ScheduleRun } from "~/lib/api";
import { lateText, runDurationText } from "~/lib/schedules";

/**
 * The last 10 runs of a schedule (spec 047 D10): the Step pill, the start, the duration, the
 * summary and the lateness. `version` changes when the schedule's newest run does, so the list
 * reloads while a run goes from running to its outcome.
 */
export function RunList({ scheduleId, version }: { scheduleId: string; version: string }) {
  const [runs, setRuns] = useState<ScheduleRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the reload trigger.
  useEffect(() => {
    let live = true;
    getScheduleRuns(scheduleId, 10).then(
      (page) => {
        if (live) {
          setRuns(page.runs);
          setError(null);
        }
      },
      (e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : "Unexpected error");
      },
    );
    return () => {
      live = false;
    };
  }, [scheduleId, version]);

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  if (runs === null) return <p className="text-sm text-fg-muted">Loading runs...</p>;
  if (runs.length === 0) return <p className="text-sm text-fg-muted">No runs yet.</p>;

  return (
    <Table aria-label="Recent runs">
      <TableHeader>
        <TableRow>
          <TableHead>Result</TableHead>
          <TableHead>Started</TableHead>
          <TableHead>Duration</TableHead>
          <TableHead>Summary</TableHead>
          <TableHead>Lateness</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runs.map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              <StatusBadge family="Step" state={r.state} />
            </TableCell>
            <TableCell className="text-xs whitespace-nowrap">
              {formatTime(r.startedAt ?? r.scheduledFor)}
              {r.trigger === "manual" ? <span className="ml-1 text-fg-muted">(manual)</span> : null}
            </TableCell>
            <TableCell className="text-xs whitespace-nowrap">
              {runDurationText(r.startedAt, r.finishedAt)}
            </TableCell>
            <TableCell className="whitespace-normal">{r.summary || "-"}</TableCell>
            <TableCell className="text-xs whitespace-nowrap">{lateText(r.lateBy)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
