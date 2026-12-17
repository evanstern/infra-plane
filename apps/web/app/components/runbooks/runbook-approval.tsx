// ADR-0131: the commands of a run, shown in full before anything runs, with one button to approve
// them all and one to keep asking at each command. Every command is the exact text with the run's
// parameters filled in, where it runs, as whom, and the time limit, as each step's plan will show.
import type { RunbookStepView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { fingerprintsOf } from "~/lib/runbooks";

const pre =
  "mono m-0 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border bg-bg-sunken p-2 text-xs [overflow-wrap:anywhere]";

export function CommandsOffer({
  steps,
  busy,
  labelOf,
  onApprove,
  onAskEach,
}: {
  steps: readonly RunbookStepView[];
  busy: boolean;
  labelOf: (step: RunbookStepView) => string;
  onApprove: () => void;
  onAskEach: () => void;
}) {
  const complete = fingerprintsOf(steps) !== null;
  return (
    <section
      aria-label="Approve the commands"
      data-slot="commands-offer"
      className="space-y-3 rounded-md border border-l-[3px] border-l-ic-accent bg-bg-sunken p-4"
    >
      <p className="m-0 text-sm font-medium">
        These are the {steps.length} commands this run will make. Nothing has run.
      </p>
      <ol className="m-0 list-none space-y-3 p-0">
        {steps.map((s) => (
          <li key={s.index} data-slot="offer-command" className="space-y-1 text-sm">
            <p className="m-0 font-medium">
              {s.index + 1}. {labelOf(s)}
            </p>
            <p className="m-0 text-fg-muted">
              on <span className="mono">{s.command?.host}</span>
              {s.command?.account ? (
                <>
                  {" "}
                  as <span className="mono">{s.command.account}</span>
                </>
              ) : null}{" "}
              · stops after {s.command?.timeoutSec} s
            </p>
            <pre className={pre}>{s.command?.text}</pre>
          </li>
        ))}
      </ol>
      {complete ? null : (
        <p role="status" className="m-0 text-sm text-destructive">
          A command cannot be shown whole (no runbook account on its host), so these cannot be
          approved together.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy || !complete} onClick={onApprove}>
          Approve these {steps.length} commands
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onAskEach}>
          Ask me at each instead
        </Button>
      </div>
    </section>
  );
}
