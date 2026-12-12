import type { TimelineEventView, TimelineKind } from "@infra-plane/contracts";
import {
  Archive,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  CalendarCog,
  CircleAlert,
  CircleCheck,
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
  Wrench,
} from "lucide-react";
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
  "storage.remount": { icon: HardDrive, label: "Share remounted" },
  "report.written": { icon: FileText, label: "Report written" },
  "deploy.started": { icon: Rocket, label: "Deploy started" },
  "deploy.succeeded": { icon: Rocket, label: "Deploy succeeded" },
  "deploy.failed": { icon: Rocket, label: "Deploy failed" },
  "network.synced": { icon: Network, label: "Routes or DNS synced" },
  "network.sync-failed": { icon: Network, label: "Routes or DNS sync failed" },
  "vm.proposed": { icon: Server, label: "VM proposed" },
  "iac.applied": { icon: Server, label: "IaC changes applied" },
  "iac.apply-failed": { icon: Server, label: "IaC apply failed" },
  "image.bump-opened": { icon: GitPullRequest, label: "Image bump pull request opened" },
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
