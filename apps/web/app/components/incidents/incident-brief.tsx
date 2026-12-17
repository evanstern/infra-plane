// The brief at the top of the incident page (TASK-194 D1): the title, the state with its severity,
// one sentence on where the incident stands, three facts (what it touches, since when, the newest
// reading) and the buttons of the state, passed as children.

import type { IncidentView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { entityPath } from "@infra-plane/ui/components/ds/timeline-row";
import { Link } from "react-router";
import type { IncidentBrief } from "~/lib/incidents";

const STATE_WORDS: Record<IncidentView["status"], string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
};

function Entity({ entity }: { entity: string }) {
  const href = entityPath(entity);
  return href ? (
    <Link to={href} className="mono text-fg-accent underline-offset-2 hover:underline">
      {entity}
    </Link>
  ) : (
    <span className="mono text-fg-muted">{entity}</span>
  );
}

export function IncidentBriefHeader({
  view,
  brief,
  children,
}: {
  view: IncidentView;
  brief: IncidentBrief;
  children: React.ReactNode;
}) {
  return (
    <header data-slot="incident-brief" className="grid gap-3">
      <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{view.title}</h1>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <StatusBadge family="Incident" state={view.status} />
        <span className="sr-only">{STATE_WORDS[view.status]}.</span>
        <span>
          Severity <span className="font-medium">{view.severity}</span>
        </span>
      </div>
      <p data-slot="incident-sentence" className="m-0 text-base">
        {brief.sentence}
      </p>
      <dl className="m-0 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[auto_auto_1fr]">
        <div className="grid gap-0.5">
          <dt className="text-fg-muted">Touches</dt>
          <dd className="m-0 flex flex-wrap items-center gap-x-2">
            {brief.touches.length === 0 ? (
              <span className="text-fg-muted">Nothing named.</span>
            ) : null}
            {brief.touches.map((e) => (
              <Entity key={e} entity={e} />
            ))}
            {brief.moreTouches > 0 ? (
              <span className="text-fg-muted">and {brief.moreTouches} more</span>
            ) : null}
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-fg-muted">Since</dt>
          <dd className="m-0">
            {brief.since.relative} <span className="text-fg-muted">({brief.since.absolute})</span>
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-fg-muted">Now</dt>
          <dd className="m-0 [overflow-wrap:anywhere]">
            {brief.now ? (
              <>
                {brief.now.fact}{" "}
                <span className="mono text-xs text-fg-muted">{brief.now.source}</span>
              </>
            ) : (
              <span className="text-fg-muted">No reading yet.</span>
            )}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2">{children}</div>
    </header>
  );
}
