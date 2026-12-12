// The pieces of scheduled drift checks (spec 073) the Drift report, the stack's Changes tab and the
// Inbox evidence share: "Last checked", the Infrastructure section and the config diff. No value of
// a secret or of an attribute is ever shown: the data holds addresses, actions and names only.
import type { ConfigDrift, IacWorkspaceFinding } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import type { DriftReport } from "~/lib/api";
import {
  configDetail,
  configPillState,
  IAC_CONFIG_HINT,
  type LoadedCheck,
  NO_CHECK_HINT,
  resourceLine,
  runHref,
  workspacePillState,
} from "~/lib/drift-checks";

/**
 * "Last checked <ago>" with the check's outcome and a link to the run that made it. `lastCheck` is
 * undefined where no check is configured (the line is left out) and null before the first run.
 */
export function LastChecked({
  lastCheck,
  loaded,
  nowMs,
}: {
  lastCheck: DriftReport["lastCheck"];
  loaded: LoadedCheck | null;
  nowMs: number;
}) {
  if (lastCheck === undefined) return null;
  if (lastCheck === null) {
    return (
      <p data-slot="last-checked" className="text-sm text-muted-foreground">
        {NO_CHECK_HINT}
      </p>
    );
  }
  return (
    <p data-slot="last-checked" className="flex flex-wrap items-center gap-x-2 text-sm">
      <span>
        Last checked{" "}
        <time dateTime={lastCheck.finishedAt} title={formatTime(lastCheck.finishedAt)}>
          {nowMs > 0 ? formatAgo(lastCheck.finishedAt, nowMs) : formatTime(lastCheck.finishedAt)}
        </time>
      </span>
      {lastCheck.outcome === "failed" ? (
        <span className="text-destructive">
          The check failed
          {loaded?.check.error ? `: ${loaded.check.error}` : ""}. The findings below are from an
          earlier one.
        </span>
      ) : null}
      <Link to={runHref(loaded?.scheduleId ?? null)} className="underline underline-offset-2">
        Open the run
      </Link>
    </p>
  );
}

/** A stack's config check as a pill, with the reason when it was not checked or failed. */
export function ConfigPill({ config }: { config: ConfigDrift }) {
  const detail = configDetail(config);
  return (
    <StatusBadge
      family="Drift"
      state={configPillState(config)}
      {...(detail === undefined ? {} : { detail })}
    />
  );
}

/** The config check in words and, when the runner's check mode found a difference, its diff. */
export function ConfigDiff({ config, label }: { config: ConfigDrift; label: string }) {
  return (
    <fieldset className="m-0 min-w-0 space-y-2 border-0 p-0" aria-label={label}>
      <p className="text-sm">
        {config.state === "drifted"
          ? `The deploy runner's check mode found differences at ${config.revision ?? "the last deployed revision"}.`
          : config.state === "in-sync"
            ? `The deploy runner's check mode found no differences at ${config.revision ?? "the last deployed revision"}.`
            : config.state === "failed"
              ? `The check failed${config.reason ? `: ${config.reason}` : ""}.`
              : `Not checked${config.reason ? `: ${config.reason}` : ""}.`}
      </p>
      {config.diff ? (
        <pre className="mono max-h-80 overflow-auto rounded-md border p-3 text-xs">
          {config.diff}
        </pre>
      ) : null}
    </fieldset>
  );
}

function ResourceList({ ws }: { ws: IacWorkspaceFinding }) {
  if (ws.state === "failed") {
    return (
      <span className="text-sm text-destructive">
        The check failed: {ws.errorWord ?? "unknown"}
      </span>
    );
  }
  if (ws.state === "in-sync") return <span className="text-sm text-muted-foreground">-</span>;
  if (ws.resources.length === 0) {
    return (
      <span className="text-sm text-muted-foreground">
        The plan found drift but gave no details.
      </span>
    );
  }
  return (
    <ul aria-label={`Resources of ${ws.id}`} className="mono space-y-1 text-xs">
      {ws.resources.map((r) => (
        <li key={`${r.addr}:${r.action}`}>{resourceLine(r)}</li>
      ))}
    </ul>
  );
}

/**
 * The Drift report's "Infrastructure" section: one row per IaC workspace with its state and, for a
 * drifted one, the resource addresses and the names of the attributes that differ. `workspaces` is
 * undefined where drift checks are not configured; the section is then left out.
 */
export function InfrastructureSection({
  workspaces,
  checked,
}: {
  workspaces: readonly IacWorkspaceFinding[] | undefined;
  /** A check has run (or is configured), so an empty list means no workspace, not no data. */
  checked: boolean;
}) {
  if (workspaces === undefined && !checked) return null;
  const list = workspaces ?? [];
  return (
    <section id="infrastructure" aria-label="Infrastructure" className="space-y-3">
      <h2 className="text-lg font-semibold">Infrastructure</h2>
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{IAC_CONFIG_HINT}</p>
      ) : (
        <Table aria-label="Workspaces">
          <TableHeader>
            <TableRow>
              <TableHead>Workspace</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Resources that differ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((w) => (
              <TableRow key={w.id}>
                <TableCell className="mono font-medium">{w.id}</TableCell>
                <TableCell>
                  <StatusBadge
                    family="Drift"
                    state={workspacePillState(w)}
                    {...(w.state === "failed" ? { detail: "check failed" } : {})}
                  />
                </TableCell>
                <TableCell className="whitespace-normal">
                  <ResourceList ws={w} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
