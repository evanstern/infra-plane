import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { waitingNotice } from "~/lib/agents";
import { getRun, planPath, type RunView, runPath } from "~/lib/api";
import type { EvidenceBody } from "./evidence-bodies";

/**
 * The body of a `run.waiting` item (spec 052): the run's own state and the plan it waits on, read
 * live, each with a link. Approval happens on the plan page, never here. A failed read leaves the
 * item's own rows and buttons, which already link both.
 */
export const RunWaitingEvidence: EvidenceBody = ({ item }) => {
  const [run, setRun] = useState<RunView | null>(null);
  useEffect(() => {
    let live = true;
    void getRun(item.entity.id).then(
      (r) => live && setRun(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [item.entity.id]);

  if (run === null) return null;
  const notice = waitingNotice(run);
  return (
    <section aria-label="The run" data-slot="run-evidence" className="grid gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge family="Run" state={run.state} />
        <Link
          to={runPath(run.id)}
          className="font-medium text-fg-accent underline-offset-2 hover:underline"
        >
          Open the run
        </Link>
        <span className="text-fg-muted">
          {run.toolCalls} tool {run.toolCalls === 1 ? "call" : "calls"} so far
        </span>
      </div>
      {notice ? <p className="m-0 max-w-prose text-fg-muted">{notice}</p> : null}
      {run.planIds.length > 0 ? (
        <ul className="m-0 grid list-none gap-1 p-0">
          {run.planIds.map((id) => (
            <li key={id} className="flex flex-wrap items-center gap-2">
              <Link
                to={planPath(id)}
                className="font-medium text-fg-accent underline-offset-2 hover:underline"
              >
                Open the plan
              </Link>
              <span className="mono text-xs text-fg-muted [overflow-wrap:anywhere]">{id}</span>
              {run.waitingOnPlanId === id ? (
                <span className="text-fg-muted">the run waits on this one</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
};
