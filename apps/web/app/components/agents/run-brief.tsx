import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatDuration } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { runFound, runSentence, startedByText, toolCallsText } from "~/lib/agents";
import { formatTime, type PlanDetail, planPath, type RunView } from "~/lib/api";
import { RunFacts } from "./run-facts";

const muted = "text-fg-muted";

/** The plans the run proposed that were applied, as the "Changed" fact. */
function Changed({ run, plans }: { run: RunView; plans: Record<string, PlanDetail> }) {
  const applied = run.planIds.flatMap((id) => {
    const d = plans[id];
    return d && d.status === "applied" ? [d] : [];
  });
  if (applied.length === 0) return <span className={muted}>Nothing changed</span>;
  return (
    <ul className="m-0 grid list-none gap-1 p-0">
      {applied.map((d) => (
        <li key={d.id}>
          <Link to={planPath(d.id)} className="text-fg-accent underline-offset-2 hover:underline">
            {d.brief?.title ?? `Plan ${d.id}`}
          </Link>{" "}
          <span className={muted}>
            · approved by {d.approval?.operator.displayName ?? "the operator"}, done
          </span>
        </li>
      ))}
    </ul>
  );
}

const resultText = (state: RunView["state"]): string =>
  state === "failed" ? "Failed" : state === "canceled" ? "Canceled" : "Finished";

/**
 * The run page's brief (spec 155): what was asked as the title, the state, one sentence on where the
 * run stands and three facts. A finished run's sentence is its result, marked as the agent's own
 * words. `cancel` is offered here unless the plan section carries it.
 */
export function RunBrief({
  run,
  plans,
  cancel,
}: {
  run: RunView;
  plans: Record<string, PlanDetail>;
  cancel: { busy: boolean; onCancel: () => void } | null;
}) {
  const agent = <ActorTag kind="agent" name={run.runtimeName} />;
  const started = (
    <>
      {formatTime(run.createdAt)} <span className={muted}>· {startedByText(run.startedBy)}</span>
    </>
  );
  const found = runFound(run);
  let facts: { label: string; value: React.ReactNode }[];
  if (run.state === "completed" || run.state === "failed" || run.state === "canceled") {
    const seconds = run.finishedAt
      ? Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.createdAt)) / 1000))
      : null;
    facts = [
      {
        label: "Agent",
        value: (
          <>
            {agent}
            {run.state === "completed" && run.result ? (
              <span className={muted}> · the sentence above is its own words</span>
            ) : null}
          </>
        ),
      },
      {
        label: "Took",
        value: `${seconds === null ? "" : `${formatDuration(seconds)}, `}${toolCallsText(run.toolCalls)}`,
      },
      run.state === "completed"
        ? { label: "Changed", value: <Changed run={run} plans={plans} /> }
        : { label: "Result", value: resultText(run.state) },
    ];
  } else {
    facts = [
      { label: "Agent", value: agent },
      { label: "Started", value: started },
      found
        ? { label: "Found", value: found }
        : { label: "Tool calls", value: String(run.toolCalls) },
    ];
  }
  return (
    <header data-slot="run-brief" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="m-0 min-w-0 text-2xl font-semibold [overflow-wrap:anywhere]">
          {run.task.trim() || "Agent run"}
        </h1>
        <StatusBadge family="Run" state={run.state} />
        {cancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cancel.busy}
            onClick={cancel.onCancel}
          >
            Cancel run
          </Button>
        ) : null}
      </div>
      <p data-slot="run-sentence" className="m-0 text-sm [overflow-wrap:anywhere]">
        {runSentence(run)}
      </p>
      <RunFacts facts={facts} slot="run-facts" />
    </header>
  );
}
