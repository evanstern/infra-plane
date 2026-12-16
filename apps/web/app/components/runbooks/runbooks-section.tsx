// The Runbooks section of the Automation page (spec 118 D8): each runbook the document sources hold,
// with whether it can be run from here (in words), and the last run. Its source path is on its page.
import type { RunbookListView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link } from "react-router";
import { formatTime } from "~/lib/api";
import { runbookPath, runbookRunnableText } from "~/lib/runbooks";

export function RunbooksSection({ initial }: { initial: RunbookListView }) {
  return (
    <section aria-labelledby="runbooks-heading" className="space-y-4">
      <h2 id="runbooks-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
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
        <ul aria-label="Runbooks" className="divide-y rounded-md border">
          {initial.runbooks.map((r) => (
            <li
              key={r.id}
              data-slot="runbook-row"
              className="grid gap-x-3 gap-y-1 px-3 py-2 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-center"
            >
              <Link
                to={runbookPath(r.id)}
                className="text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
              >
                {r.title}
              </Link>
              <span data-slot="runbook-runnable" className="text-sm text-fg-muted">
                {runbookRunnableText(r)}
              </span>
              <span className="text-sm">
                {r.lastRun ? (
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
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
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
