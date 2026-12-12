import { EffectMark } from "@infra-plane/ui/components/ds/effect-mark";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { runPath, startInvestigation } from "~/lib/api";

/**
 * "Investigate" on an alert item (spec 053 D3): starts an investigation run about the item and
 * opens its page. The agent reads and records hypotheses; a change it wants comes back as a plan
 * the operator approves. Without a runtime of role Investigator the button is disabled and says
 * why, with a link to Settings (R2).
 */
export function InvestigateAction({
  subject,
  hasRuntime,
}: {
  subject: string;
  hasRuntime: boolean;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function investigate() {
    setBusy(true);
    setError(null);
    try {
      const run = await startInvestigation({ subject }, csrf);
      await navigate(runPath(run.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return (
    <div data-slot="investigate" className="grid gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          data-run="investigate"
          disabled={busy || !hasRuntime}
          aria-describedby={hasRuntime ? undefined : "investigate-reason"}
          onClick={() => void investigate()}
        >
          Investigate
        </Button>
        <EffectMark effect="run" />
        <span className="text-fg-muted">
          An agent reads what it needs, records what it thinks and proposes a plan if a change is
          needed.
        </span>
      </div>
      {hasRuntime ? null : (
        <p id="investigate-reason" data-slot="investigate-reason" className="text-fg-muted">
          No investigator runtime is configured.{" "}
          <Link to="/settings" className="text-fg-accent underline-offset-2 hover:underline">
            Add one in Settings
          </Link>{" "}
          with the Investigator role.
        </p>
      )}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
