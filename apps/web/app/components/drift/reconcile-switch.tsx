import type { ReconcileView } from "@infra-plane/contracts";
import { useState } from "react";
import { DisclosureLine } from "~/components/disclosure-line";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, setReconcile } from "~/lib/api";
import { reconcileSourceSentence } from "~/lib/drift-checks";
import { reconcileLine } from "~/lib/stack-overview";

/**
 * The stack's Reconcile switch (spec 073, US4). On, a scheduled drift check that finds the stack
 * drifted proposes one deploy plan to the declared revision; it waits in the Inbox and only an
 * operator approves and applies it. The switch records a setting that wins over configuration, and
 * the sentence beside it says which of the two applies. It shows only where drift checks run.
 */
export function ReconcileSwitch({
  host,
  stack,
  initial,
}: {
  host: string;
  stack: string;
  initial: ReconcileView | null;
}) {
  const csrf = useCsrf();
  const [view, setView] = useState<ReconcileView | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (view === null) return null;

  async function toggle(enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      setView(await setReconcile(host, stack, enabled, csrf));
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  const line = reconcileLine(view);
  return (
    <DisclosureLine
      slot="reconcile"
      summary={
        <>
          <span className="font-medium">{line.title}</span>
          <span className="text-xs text-muted-foreground">{line.sub}</span>
        </>
      }
    >
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          role="switch"
          aria-checked={view.effective}
          aria-label="Reconcile"
          checked={view.effective}
          disabled={busy}
          onChange={(e) => void toggle(e.target.checked)}
        />
        Propose a deploy plan when a check finds this stack drifted
      </label>
      <p
        data-slot="reconcile-source"
        data-source={view.source}
        className="text-sm text-muted-foreground"
      >
        {reconcileSourceSentence(view)}
      </p>
      <p className="text-sm text-muted-foreground">
        The plan waits in the Inbox; nothing is applied until an operator approves it.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </DisclosureLine>
  );
}
