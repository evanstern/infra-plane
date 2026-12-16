// The Runbooks section of the Automation page (spec 118 D8): each runbook the document sources hold,
// with its source, how many steps can run, and the last run.
import type { RunbookListView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { Link } from "react-router";
import { formatTime } from "~/lib/api";
import { runbookPath } from "~/lib/runbooks";

export function RunbooksSection({ initial }: { initial: RunbookListView }) {
  return (
    <section aria-labelledby="runbooks-heading" className="space-y-4">
      <h2 id="runbooks-heading" className="text-lg font-semibold">
        Runbooks
      </h2>
      {initial.skipped.length > 0 ? (
        <p className="text-sm text-fg-muted">
          Not read: {initial.skipped.join(", ")}. The list may be missing runbooks.
        </p>
      ) : null}
      {initial.runbooks.length === 0 ? (
        <p data-slot="runbooks-empty" className="text-sm text-fg-muted">
          No runbooks found. A runbook is a document whose title or path says so; mark its runnable
          steps as infra-plane blocks.
        </p>
      ) : (
        <Table aria-label="Runbooks">
          <TableHeader>
            <TableRow>
              <TableHead>Runbook</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Runnable steps</TableHead>
              <TableHead>Last run</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {initial.runbooks.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-normal">
                  <Link
                    to={runbookPath(r.id)}
                    className="text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                  >
                    {r.title}
                  </Link>
                </TableCell>
                <TableCell className="mono">{r.source}</TableCell>
                <TableCell className="tabular-nums">
                  {r.runnableSteps}
                  {r.invalidSteps > 0 ? ` (${r.invalidSteps} cannot run)` : ""}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {r.lastRun ? (
                    <span className="inline-flex items-center gap-2">
                      <StatusBadge
                        family="Step"
                        state={r.lastRun.state === "finished" ? "succeeded" : "running"}
                      />
                      <Link
                        to={runbookPath(r.id, r.lastRun.id)}
                        className="text-fg-accent underline-offset-2 hover:underline"
                      >
                        {formatTime(r.lastRun.startedAt)}
                      </Link>
                    </span>
                  ) : (
                    <span className="text-fg-muted">never</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
