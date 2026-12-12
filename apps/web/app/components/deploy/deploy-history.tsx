import type { DeployRecordView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { useNavigate } from "react-router";
import { DeployHint } from "~/components/deploy/deploy-hint";
import { useCsrf } from "~/components/vm-actions";
import { PlanMark } from "~/components/workload-actions";
import { ApiError, createStackPlan, planPath } from "~/lib/api";
import {
  currentDeploy,
  type DeploysResponse,
  kindWord,
  rollbackOffer,
  shortRevision,
} from "~/lib/deploys";

function RollbackButton({
  host,
  stack,
  row,
}: {
  host: string;
  stack: string;
  row: DeployRecordView;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function plan() {
    setBusy(true);
    setError(null);
    try {
      const created = await createStackPlan("stack.rollback", host, stack, csrf, row.revision);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`Roll back to ${shortRevision(row.revision)}`}
        onClick={() => void plan()}
      >
        Roll back to this
        <PlanMark />
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The Changes tab's "Deploys" section (spec 058, US3): each deploy of the stack, newest first, with
 * its revision, runner, outcome, who approved it and when. A successful deploy that is not the
 * current one offers "Roll back to this", which makes a rollback plan; a source that cannot serve an
 * old revision shows it disabled with the reason.
 */
export function DeployHistory({
  host,
  stack,
  deploys,
}: {
  host: string;
  stack: string;
  deploys: DeploysResponse;
}) {
  const current = currentDeploy(deploys.deploys);
  return (
    <section aria-label="Deploys" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Deploys</h2>
        {deploys.runner ? (
          <span className="text-sm text-muted-foreground">
            runner <span className="mono">{deploys.runner.id}</span> ({deploys.runner.kind})
          </span>
        ) : null}
      </div>
      {deploys.runner === null ? <DeployHint /> : null}
      {deploys.deploys.length === 0 ? (
        <p className="text-sm text-muted-foreground">No deploy of this stack is recorded.</p>
      ) : (
        <Table aria-label="Deploy history">
          <TableHeader>
            <TableRow>
              <TableHead>Revision</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Runner</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead>Approved by</TableHead>
              <TableHead>Started</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {deploys.deploys.map((d) => {
              const offer = rollbackOffer(deploys, d);
              return (
                <TableRow key={d.id} data-deploy={d.id}>
                  <TableCell className="mono font-medium">
                    <span title={d.revision}>{shortRevision(d.revision)}</span>
                    {current?.id === d.id ? (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        current
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>{kindWord(d)}</TableCell>
                  <TableCell className="mono">{d.runnerId}</TableCell>
                  <TableCell>
                    <StatusBadge family="Step" state={d.outcome} />
                  </TableCell>
                  <TableCell>{d.actor}</TableCell>
                  <TableCell>{formatTime(d.startedAt)}</TableCell>
                  <TableCell className="text-right">
                    {offer === null ? (
                      <a
                        href={planPath(d.planId)}
                        className="text-sm underline"
                        aria-label={`Open the plan of the ${kindWord(d)} at ${shortRevision(d.revision)}`}
                      >
                        Plan
                      </a>
                    ) : offer.ok ? (
                      <RollbackButton host={host} stack={stack} row={d} />
                    ) : (
                      <div className="flex flex-col items-end gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled
                          aria-label={`Roll back to ${shortRevision(d.revision)}`}
                        >
                          Roll back to this
                        </Button>
                        <span className="max-w-64 text-xs text-muted-foreground">
                          {offer.reason}
                        </span>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
