// The runbooks of an entity's Docs tab (spec 118 D8): every runbook the sources hold, with Run
// beside those that have runnable steps. Run opens the dialog with `entity` filled.
import type { RunbookListView, RunbookView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { getRunbook, getRunbooks, runbookPath, startRunWithReads } from "~/lib/runbooks";
import { RunDialog } from "./run-dialog";

export function EntityRunbooks({ entity }: { entity: string }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [list, setList] = useState<RunbookListView | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<RunbookView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getRunbooks().then(
      (l) => live && setList(l),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);

  if (failed) {
    return <p className="text-sm text-fg-muted">Runbooks could not be loaded.</p>;
  }
  if (list === null) return <p className="text-sm text-fg-muted">Loading runbooks...</p>;
  if (list.runbooks.length === 0) return null;

  return (
    <section aria-labelledby="entity-runbooks" className="space-y-2">
      <h2 id="entity-runbooks" className="text-lg font-semibold">
        Runbooks
      </h2>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ul aria-label="Runbooks" className="divide-y rounded-md border">
        {list.runbooks.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
            <Link
              to={runbookPath(r.id)}
              className="text-fg-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {r.title}
            </Link>
            <span className="mono text-fg-muted">{r.locator}</span>
            {r.runnableSteps > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Run ${r.title}`}
                onClick={() => {
                  setError(null);
                  getRunbook(r.id).then(setDialog, (e: unknown) =>
                    setError(e instanceof Error ? e.message : "Unexpected error"),
                  );
                }}
              >
                Run
              </Button>
            ) : (
              <span className="text-fg-muted">no runnable steps</span>
            )}
          </li>
        ))}
      </ul>
      {dialog ? (
        <RunDialog
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          title={dialog.title}
          params={dialog.params}
          entity={entity}
          onStart={async (params) => {
            const run = await startRunWithReads({ runbookId: dialog.id, params }, csrf);
            setDialog(null);
            navigate(runbookPath(dialog.id, run.id));
          }}
        />
      ) : null}
    </section>
  );
}
