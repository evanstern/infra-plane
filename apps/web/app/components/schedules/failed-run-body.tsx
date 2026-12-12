import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useEffect, useState } from "react";
import { getScheduleRuns, type ScheduleRun } from "~/lib/api";
import type { EvidenceBody } from "../inbox/evidence-bodies";

/**
 * The Inbox evidence body of `schedule.failed` (spec 047 D8): the summary and the detail rows of
 * the latest failed run, so the item shows which source stopped answering without a click.
 */
export const ScheduleFailedBody: EvidenceBody = ({ item }) => {
  const [run, setRun] = useState<ScheduleRun | null | undefined>(undefined);
  const scheduleId = item.entity.id;

  useEffect(() => {
    let live = true;
    getScheduleRuns(scheduleId, 10).then(
      (page) => {
        if (live) setRun(page.runs.find((r) => r.state === "failed") ?? null);
      },
      () => {
        if (live) setRun(null);
      },
    );
    return () => {
      live = false;
    };
  }, [scheduleId]);

  if (!run) return null;
  const columns = [...new Set(run.rows.flatMap((r) => Object.keys(r)))];
  return (
    <section aria-label="Failed run" className="grid gap-2">
      <p className="text-sm">{run.summary}</p>
      {run.rows.length > 0 ? (
        <Table aria-label="Run detail">
          <TableHeader>
            <TableRow>
              {columns.map((c) => (
                <TableHead key={c}>{c}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {run.rows.map((row, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: detail rows have no id.
              <TableRow key={i}>
                {columns.map((c) => (
                  <TableCell key={c} className="whitespace-normal">
                    {row[c] === null || row[c] === undefined ? "-" : String(row[c])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </section>
  );
};
