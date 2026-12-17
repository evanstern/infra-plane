import type { TimelineEventView, TimelineKind } from "@infra-plane/contracts";
import {
  Archive,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  CalendarCog,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  ClipboardCheck,
  FilePlus,
  FileText,
  FileX,
  GitPullRequest,
  HardDrive,
  Hourglass,
  KeyRound,
  type LucideIcon,
  Network,
  Rocket,
  Server,
  ShieldCheck,
  Siren,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { formatTimeFixed, useTimeFormat } from "../../lib/format";
import { cn } from "../../lib/utils";
import { ActorTag, toActorTag } from "./actor-tag";
import { StatusBadge } from "./status-badge";

const KIND_ICONS: Record<TimelineKind, { icon: LucideIcon; label: string }> = {
  "plan.proposed": { icon: FilePlus, label: "Plan proposed" },
  "plan.approved": { icon: ClipboardCheck, label: "Plan approved" },
  "plan.rejected": { icon: FileX, label: "Plan rejected" },
  "change.applied": { icon: Wrench, label: "Change applied" },
  "backup.run": { icon: Archive, label: "Backup run" },
  "restore-proof.recorded": { icon: ShieldCheck, label: "Restore proof recorded" },
  "agent-key.created": { icon: KeyRound, label: "Agent key created" },
  "agent-key.revoked": { icon: KeyRound, label: "Agent key revoked" },
  "alert.fired": { icon: BellRing, label: "Alert fired" },
  "alert.resolved": { icon: BellOff, label: "Alert resolved" },
  "notification.sent": { icon: Bell, label: "Notification sent" },
  "schedule.run": { icon: CalendarClock, label: "Schedule run" },
  "schedule.change": { icon: CalendarCog, label: "Schedule changed" },
  "runbook.run": { icon: ClipboardCheck, label: "Runbook run" },
  "storage.remount": { icon: HardDrive, label: "Share remounted" },
  "cert.renewed": { icon: ShieldCheck, label: "Certificate renewal" },
  "device.found": { icon: CircleHelp, label: "Unknown device found" },
  "device.adopted": { icon: CircleCheck, label: "Device adopted" },
  "device.ignored": { icon: CircleDashed, label: "Device ignored" },
  "network.scanned": { icon: Network, label: "Network scanned" },
  "report.written": { icon: FileText, label: "Report written" },
  "deploy.started": { icon: Rocket, label: "Deploy started" },
  "deploy.succeeded": { icon: Rocket, label: "Deploy succeeded" },
  "deploy.failed": { icon: Rocket, label: "Deploy failed" },
  "network.synced": { icon: Network, label: "Routes or DNS synced" },
  "network.sync-failed": { icon: Network, label: "Routes or DNS sync failed" },
  incident: { icon: Siren, label: "Incident" },
  "vm.proposed": { icon: Server, label: "VM proposed" },
  "iac.applied": { icon: Server, label: "IaC changes applied" },
  "iac.apply-failed": { icon: Server, label: "IaC apply failed" },
  "image.bump-opened": { icon: GitPullRequest, label: "Image bump pull request opened" },
  "fix-pr.opened": { icon: GitPullRequest, label: "Pull request opened" },
  "engine.unreachable": { icon: CircleAlert, label: "Context engine became unreachable" },
  "engine.recovered": { icon: CircleCheck, label: "Context engine answering again" },
  "engine.slow": { icon: Hourglass, label: "Context engine became slow" },
  "engine.slow-cleared": { icon: CircleCheck, label: "Context engine no longer slow" },
};

/** The human label of a kind, for filters and the icon's accessible name. */
export const timelineKindLabel = (kind: TimelineKind): string => KIND_ICONS[kind].label;

/**
 * The outcome pill's state, from the existing state table. `ok` shows no pill: a row that
 * happened and worked is the normal case. `running` has no Outcome entry, so it uses the Step one.
 */
function outcomePill(
  outcome: TimelineEventView["outcome"],
): { family: string; state: string } | null {
  if (outcome === "failed") return { family: "Outcome", state: "failed" };
  if (outcome === "unknown") return { family: "Outcome", state: "unknown" };
  if (outcome === "running") return { family: "Step", state: "running" };
  return null;
}

/** `vm:101`, `node:<name>` and `share:<instance>/<share>` and `engine:<name>` have estate pages; other keys render as text, never a dead link. */
export function entityPath(entity: string): string | null {
  const vm = /^vm:([1-9][0-9]*)$/.exec(entity);
  if (vm) return `/estate/vms/${vm[1]}`;
  const node = /^node:(.+)$/.exec(entity);
  if (node?.[1]) return `/estate/nodes/${encodeURIComponent(node[1])}`;
  const engine = /^engine:(.+)$/.exec(entity);
  if (engine?.[1]) return `/estate/engines/${encodeURIComponent(engine[1])}`;
  const share = /^share:([^/]+)\/(.+)$/.exec(entity);
  return share?.[1] && share[2]
    ? `/estate/shares/${encodeURIComponent(share[1])}/${encodeURIComponent(share[2])}`
    : null;
}

/**
 * One timeline event (additions-proposal 4.7): time, actor (and "via assistant"), kind icon,
 * one-line summary, the entity, a link to the record. The entity links only where a page exists.
 */
export function TimelineRow({
  event,
  showEntity = true,
  selected = false,
  className,
}: {
  event: TimelineEventView;
  /** False where the list is already fixed to one entity (the Changes tab). */
  showEntity?: boolean;
  /** The assistant (or the operator) picked this row: marked in the page, never a state. */
  selected?: boolean;
  className?: string;
}) {
  if (event.plan) {
    return (
      <TimelinePlanRow
        event={event}
        plan={event.plan}
        showEntity={showEntity}
        selected={selected}
        className={className}
      />
    );
  }
  return (
    <TimelineEventRow
      event={event}
      showEntity={showEntity}
      selected={selected}
      className={className}
    />
  );
}

function TimelineEventRow({
  event,
  showEntity,
  selected,
  className,
}: {
  event: TimelineEventView;
  showEntity: boolean;
  selected: boolean;
  className?: string | undefined;
}) {
  const timeFormat = useTimeFormat();
  const { icon: Icon, label } = KIND_ICONS[event.kind];
  const pill = outcomePill(event.outcome);
  const entityHref = event.entity ? entityPath(event.entity) : null;
  return (
    <li
      data-slot="timeline-row"
      data-event-id={event.id}
      data-kind={event.kind}
      data-selected={selected ? "" : undefined}
      className={cn(
        selected && "bg-bg-selected",
        "flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-2 py-2 text-base hover:bg-bg-hover",
        className,
      )}
    >
      <time
        dateTime={event.at}
        title={event.at}
        className="mono w-[16ch] shrink-0 text-sm tabular-nums text-fg-muted"
      >
        {formatTimeFixed(event.at, timeFormat)}
      </time>
      <span className="inline-flex items-center gap-1.5">
        <ActorTag {...toActorTag(event.actor)} />
        {event.via ? <span className="text-fg-muted">via assistant</span> : null}
      </span>
      <span className="inline-flex text-ic-neutral" title={label}>
        <Icon aria-hidden="true" className="size-4" />
        <span className="sr-only">{label}</span>
      </span>
      <span className="min-w-0 flex-1 basis-[24ch]">{event.summary}</span>
      {showEntity && event.entity ? (
        entityHref ? (
          <Link to={entityHref} className="mono text-sm text-fg-accent underline">
            {event.entity}
          </Link>
        ) : (
          <span className="mono text-sm text-fg-muted">{event.entity}</span>
        )
      ) : null}
      {pill ? <StatusBadge family={pill.family} state={pill.state} /> : null}
      {event.link ? (
        <Link
          to={event.link}
          className="text-sm text-fg-accent underline"
          aria-label={`Open: ${event.summary}`}
        >
          Open
        </Link>
      ) : null}
    </li>
  );
}

/**
 * A plan as one row (spec 145): where the plan ended, in words, placed at its newest event. It
 * opens in place to the plan's events in order and links to the plan page. Only these rows open.
 */
function TimelinePlanRow({
  event,
  plan,
  showEntity,
  selected,
  className,
}: {
  event: TimelineEventView;
  plan: NonNullable<TimelineEventView["plan"]>;
  showEntity: boolean;
  selected: boolean;
  className?: string | undefined;
}) {
  const timeFormat = useTimeFormat();
  const [open, setOpen] = useState(false);
  const { icon: Icon, label } = KIND_ICONS[event.kind];
  const pill = outcomePill(event.outcome);
  const entityHref = event.entity ? entityPath(event.entity) : null;
  const listId = `plan-events-${plan.id}`;
  return (
    <li
      data-slot="timeline-row"
      data-event-id={event.id}
      data-kind={event.kind}
      data-plan-id={plan.id}
      data-selected={selected ? "" : undefined}
      className={cn(selected && "bg-bg-selected", "border-b border-border text-base", className)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-2 hover:bg-bg-hover">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${open ? "Hide" : "Show"} events: ${event.summary}`}
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 basis-[40ch] flex-wrap items-center gap-x-3 gap-y-1 text-left"
        >
          <time
            dateTime={event.at}
            title={event.at}
            className="mono w-[16ch] shrink-0 text-sm tabular-nums text-fg-muted"
          >
            {formatTimeFixed(event.at, timeFormat)}
          </time>
          <span className="inline-flex items-center gap-1.5">
            <ActorTag {...toActorTag(event.actor)} />
            {event.via ? <span className="text-fg-muted">via assistant</span> : null}
          </span>
          <span className="inline-flex text-ic-neutral" title={label}>
            <Icon aria-hidden="true" className="size-4" />
            <span className="sr-only">{label}</span>
          </span>
          <span className="min-w-0 flex-1 basis-[24ch]">{event.summary}</span>
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-ic-neutral transition-transform",
              open && "rotate-90",
            )}
          />
        </button>
        {showEntity && event.entity ? (
          entityHref ? (
            <Link to={entityHref} className="mono text-sm text-fg-accent underline">
              {event.entity}
            </Link>
          ) : (
            <span className="mono text-sm text-fg-muted">{event.entity}</span>
          )
        ) : null}
        {pill ? <StatusBadge family={pill.family} state={pill.state} /> : null}
      </div>
      {open ? (
        <div id={listId} className="pb-2 pl-6 pr-2">
          <ol aria-label={`Events of ${plan.title}`} className="m-0 list-none p-0 text-sm">
            {plan.events.map((e) => (
              <li
                key={e.id}
                data-slot="timeline-plan-event"
                data-event-id={e.id}
                data-kind={e.kind}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1"
              >
                <time
                  dateTime={e.at}
                  title={e.at}
                  className="mono w-[16ch] shrink-0 tabular-nums text-fg-muted"
                >
                  {formatTimeFixed(e.at, timeFormat)}
                </time>
                <span className="min-w-0 flex-1 basis-[24ch]">{e.summary}</span>
                <ActorTag {...toActorTag(e.actor)} />
                {e.via ? <span className="text-fg-muted">via assistant</span> : null}
              </li>
            ))}
          </ol>
          <Link
            to={`/plans/${encodeURIComponent(plan.id)}`}
            className="text-sm text-fg-accent underline"
            aria-label={`Open the plan: ${plan.title}`}
          >
            Open the plan
          </Link>
        </div>
      ) : null}
    </li>
  );
}

/** One entry of a timeline page: a single event, or the events of one incident (spec 066 D8). */
export type TimelineEntry =
  | { kind: "event"; event: TimelineEventView }
  | {
      kind: "incident";
      incident: NonNullable<TimelineEventView["incident"]>;
      events: TimelineEventView[];
    };

/**
 * Groups the events of a page that belong to an incident (SPEC 9.1). The group sits where the
 * incident's newest event on the page sits; its events keep the page's order. Events without an
 * incident stay single rows.
 */
export function groupTimelineEvents(events: readonly TimelineEventView[]): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const groups = new Map<string, Extract<TimelineEntry, { kind: "incident" }>>();
  for (const event of events) {
    if (!event.incident) {
      out.push({ kind: "event", event });
      continue;
    }
    const known = groups.get(event.incident.id);
    if (known) {
      known.events.push(event);
      continue;
    }
    const group = { kind: "incident" as const, incident: event.incident, events: [event] };
    groups.set(event.incident.id, group);
    out.push(group);
  }
  return out;
}

/**
 * The incident group row: a header with the incident's name and a link to its page, and the
 * incident's events nested under it as ordinary rows.
 */
export function TimelineIncidentGroup({
  incident,
  events,
  selectedIds = [],
  showEntity = true,
}: {
  incident: NonNullable<TimelineEventView["incident"]>;
  events: readonly TimelineEventView[];
  selectedIds?: readonly string[];
  showEntity?: boolean;
}) {
  return (
    <li
      data-slot="timeline-incident-group"
      data-incident-id={incident.id}
      className="border-b border-border"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-bg-sunken px-2 py-2 text-base">
        <span className="inline-flex text-ic-neutral" title="Incident">
          <Siren aria-hidden="true" className="size-4" />
          <span className="sr-only">Incident</span>
        </span>
        <Link
          to={incident.link}
          className="min-w-0 flex-1 basis-[24ch] font-semibold text-fg-accent underline"
        >
          {incident.title}
        </Link>
        <span className="text-sm text-fg-muted">
          {events.length} {events.length === 1 ? "event" : "events"}
        </span>
      </div>
      <ol aria-label={`Events of ${incident.title}`} className="m-0 list-none p-0 pl-4">
        {events.map((event) => (
          <TimelineRow
            key={event.id}
            event={event}
            showEntity={showEntity}
            selected={selectedIds.includes(event.id)}
          />
        ))}
      </ol>
    </li>
  );
}
