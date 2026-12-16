import { Button } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { formatTime, listReports, type ReportList, reportPath, writeReport } from "~/lib/api";
import { periodText } from "~/lib/reports";

/**
 * The Reports section of the Automation page (spec 054 D5): digests newest first with their period,
 * the facts found per section and when each was written, and "Write now", which writes a digest
 * of the last seven days and opens it.
 */
export function ReportsSection({ initial }: { initial: ReportList }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [page, setPage] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setPage(initial), [initial]);

  const more = useCallback(async () => {
    if (!page.nextCursor) return;
    setBusy(true);
    setError(null);
    try {
      const next = await listReports(page.nextCursor);
      setPage((prev) => ({
        reports: [...prev.reports, ...next.reports],
        nextCursor: next.nextCursor,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }, [page.nextCursor]);

  async function writeNow() {
    setBusy(true);
    setError(null);
    try {
      const report = await writeReport(csrf);
      await navigate(reportPath(report.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="reports-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="reports-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
          Reports
        </h2>
        <Button type="button" disabled={busy} onClick={() => void writeNow()}>
          Write now
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {page.reports.length === 0 ? (
        <div
          data-slot="reports-empty"
          className="max-w-xl space-y-2 rounded-md border bg-bg-sunken p-4 text-sm"
        >
          <p className="font-medium">No reports yet.</p>
          <p className="text-fg-muted">
            A weekly digest gathers what changed, failed, drifted, is unverified and went unhealthy.
            Add the weekly schedule below, or choose "Write now" for the last seven days.
          </p>
        </div>
      ) : (
        <ul aria-label="Reports" className="divide-y rounded-md border">
          {page.reports.map((r) => (
            <li
              key={r.id}
              data-slot="report-row"
              className="grid gap-x-3 gap-y-1 px-3 py-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
            >
              <span className="min-w-0">
                <Link
                  to={reportPath(r.id)}
                  className="text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                >
                  Weekly digest
                </Link>
                <span className="ml-2 text-xs text-fg-muted">{periodText(r.period)}</span>
                <span data-slot="report-headline" className="block truncate text-sm text-fg-muted">
                  {r.headline ?? "Nothing found"}
                </span>
              </span>
              <span className="whitespace-nowrap text-sm text-fg-muted">
                {formatTime(r.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {page.nextCursor ? (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void more()}>
          Load more
        </Button>
      ) : null}
    </section>
  );
}
