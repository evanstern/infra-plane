// The pieces the Health report and the Health tabs share (spec 045): the checks table grouped by
// entity, the findings list, the sources line and the host metrics. State is always a Check family
// pill (icon and label with the colour), never colour alone.
import type {
  FindingView,
  HealthCheckView,
  HealthSourceStatus,
  MetricsSampleView,
} from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Fragment } from "react";
import { Link } from "react-router";
import { LearnedBaseline, useLearnedDetectors } from "~/components/learned-baseline";
import {
  checkPill,
  entityHref,
  entityLabel,
  FINDING_LABELS,
  groupChecks,
  healthCheckHref,
  hostNumbers,
} from "~/lib/health";

const SINCE_WORD: Record<string, string> = {
  down: "down",
  flapping: "flapping",
  silent: "silent",
  up: "up",
};

function EntityHeading({ entity }: { entity: string | null }) {
  const href = entityHref(entity);
  const label = entityLabel(entity);
  return (
    <h3 className="text-sm font-semibold">
      {href ? (
        <Link to={href} className="underline-offset-2 hover:underline">
          {label}
        </Link>
      ) : (
        label
      )}
    </h3>
  );
}

function CheckRow({ check, nowMs }: { check: HealthCheckView; nowMs: number }) {
  const pill = checkPill(check.state);
  return (
    <TableRow id={check.id}>
      <TableCell>
        <StatusBadge family={pill.family} state={pill.state} />
      </TableCell>
      <TableCell className="font-medium">{check.name}</TableCell>
      <TableCell className="mono">{check.source}</TableCell>
      <TableCell>
        {check.since
          ? `${SINCE_WORD[check.state] ?? check.state} ${formatAgo(check.since, nowMs)}`
          : "no result yet"}
      </TableCell>
      <TableCell>
        {check.last ? (
          <>
            {formatAgo(check.last.at, nowMs)}
            {check.last.message ? (
              <span className="text-muted-foreground"> · {check.last.message}</span>
            ) : null}
          </>
        ) : (
          "never"
        )}
      </TableCell>
    </TableRow>
  );
}

/** The checks, grouped by entity with the worst group first (the server's order is kept). */
export function ChecksSection({
  checks,
  nowMs,
  empty,
}: {
  checks: readonly HealthCheckView[];
  nowMs: number;
  empty: string;
}) {
  const groups = groupChecks(checks);
  // Spec 130: a learned detector's check carries its last day against the baseline.
  const learned = useLearnedDetectors();
  return (
    <section aria-label="Checks" className="space-y-4">
      <h2 className="text-lg font-semibold">Checks</h2>
      {groups.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
      {groups.map((g) => (
        <div key={g.entity ?? "unplaced"} className="space-y-1">
          <EntityHeading entity={g.entity} />
          <Table aria-label={entityLabel(g.entity)}>
            <TableHeader>
              <TableRow>
                <TableHead>State</TableHead>
                <TableHead>Check</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Since</TableHead>
                <TableHead>Last result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {g.checks.map((c) => {
                const detector = c.source === "detectors" ? learned.get(c.name) : undefined;
                return (
                  <Fragment key={c.id}>
                    <CheckRow check={c} nowMs={nowMs} />
                    {detector ? (
                      <TableRow>
                        <TableCell colSpan={5}>
                          <LearnedBaseline name={detector.name} entity={detector.entity} />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ))}
    </section>
  );
}

const SEVERITY_LABEL: Record<FindingView["severity"], string> = {
  critical: "Critical",
  warning: "Warning",
};

/** "Checks that need attention": one sentence per finding, with the way to the check or entity. */
export function FindingsSection({
  findings,
  heading,
  empty,
}: {
  findings: readonly FindingView[];
  heading: string;
  empty: string;
}) {
  return (
    <section aria-label={heading} className="space-y-2">
      <h2 className="text-lg font-semibold">{heading}</h2>
      {findings.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : null}
      {findings.length > 0 ? (
        <ul className="divide-y rounded-md border">
          {findings.map((f) => {
            const href = entityHref(f.entity);
            return (
              <li key={f.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm">
                <span className="font-semibold">{SEVERITY_LABEL[f.severity]}</span>
                <span className="text-muted-foreground">{FINDING_LABELS[f.kind] ?? f.kind}</span>
                <span>{f.reason}</span>
                <span className="ml-auto flex gap-3">
                  {f.checkId ? (
                    <Link to={healthCheckHref(f.checkId)} className="underline">
                      Open check
                    </Link>
                  ) : null}
                  {href ? (
                    <Link to={href} className="underline">
                      {entityLabel(f.entity)}
                    </Link>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/** Which sources were read and when; an unreachable source is named, its data is the last good read. */
export function SourcesLine({
  sources,
  nowMs,
}: {
  sources: readonly HealthSourceStatus[];
  nowMs: number;
}) {
  const unreachable = sources.filter((s) => !s.reachable);
  return (
    <>
      <div data-testid="health-sources" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Sources:</span>
        {sources.length === 0 ? <span>none configured</span> : null}
        {sources.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1">
            <span className="mono">{s.name}</span>
            <StatusBadge family="Node" state={s.reachable ? "online" : "offline"} />
            <span className="text-muted-foreground">
              {s.readAt ? `read ${formatAgo(s.readAt, nowMs)}` : "not read yet"}
            </span>
          </span>
        ))}
      </div>
      {unreachable.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {unreachable.map((s) => (
            <p key={s.name}>
              Source {s.name} is unreachable. Its checks show the state of the last good read,{" "}
              {s.readAt ? formatAgo(s.readAt, nowMs) : "never"}.
            </p>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** The report's Hosts table: each host the metrics source reports, with its three numbers. */
export function HostsSection({ metrics }: { metrics: readonly MetricsSampleView[] }) {
  if (metrics.length === 0) return null;
  return (
    <section aria-label="Hosts">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Hosts</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Host</TableHead>
                <TableHead>Status</TableHead>
                {hostNumbers(metrics[0] as MetricsSampleView).map((n) => (
                  <TableHead key={n.label}>{n.label}</TableHead>
                ))}
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {metrics.map((m) => (
                <TableRow key={`${m.source}:${m.name}`}>
                  <TableCell>
                    <EntityNameCell sample={m} />
                  </TableCell>
                  <TableCell>{m.status}</TableCell>
                  {hostNumbers(m).map((n) => (
                    <TableCell key={n.label}>{n.value}</TableCell>
                  ))}
                  <TableCell className="mono">{m.source}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </section>
  );
}

function EntityNameCell({ sample }: { sample: MetricsSampleView }) {
  const href = entityHref(sample.entity);
  return href ? (
    <Link to={href} className="underline-offset-2 hover:underline">
      {sample.name}
    </Link>
  ) : (
    <span>{sample.name}</span>
  );
}

/** The tab's metrics: each sample as three labelled numbers (SPEC 7.2). */
export function HostMetrics({ metrics }: { metrics: readonly MetricsSampleView[] }) {
  if (metrics.length === 0) return null;
  return (
    <section aria-label="Host metrics" className="space-y-3">
      <h2 className="text-lg font-semibold">Host metrics</h2>
      {metrics.map((m) => (
        <div key={`${m.source}:${m.name}`} className="space-y-1">
          <h3 className="mono text-sm">{m.name}</h3>
          <dl className="flex gap-6">
            {hostNumbers(m).map((n) => (
              <div key={n.label}>
                <dt className="text-sm text-muted-foreground">{n.label}</dt>
                <dd className="text-xl font-semibold">{n.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
