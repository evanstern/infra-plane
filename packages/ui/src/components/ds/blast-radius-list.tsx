import { BLAST_RADIUS_MAX, type BlastRadiusView } from "@infra-plane/contracts";
import {
  Box,
  Boxes,
  CircleDot,
  Layers,
  type LucideIcon,
  Monitor,
  Package,
  Server,
} from "lucide-react";
import { useState } from "react";
import { cn } from "../../lib/utils";

/** The words each relation reads as in a row. */
export const RELATION_TEXT: Record<BlastRadiusView["entries"][number]["relation"], string> = {
  "runs-on": "runs on",
  "mounts-volume": "mounts volume",
  "joins-network": "joins network",
  "placed-on": "placed on",
  "depends-on": "depends on",
};

const KIND_ICON: Record<string, LucideIcon> = {
  node: Server,
  vm: Monitor,
  host: Box,
  stack: Layers,
  workload: Package,
  service: Boxes,
};

export function KindIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = KIND_ICON[kind] ?? CircleDot;
  return <Icon aria-hidden="true" className={cn("size-4 shrink-0 text-ic-neutral", className)} />;
}

export interface BlastRadiusListProps {
  radius: BlastRadiusView;
  /** Show this many rows, then a "Show all <n>" button. Absent: every row. */
  collapseAfter?: number;
  className?: string;
}

/**
 * The blast radius of a plan (additions §4.6, SPEC 8.1 and 8.2): a count, then a row per entity
 * with its relation and one sentence on what happens to it, then what is not touched. A source
 * that could not be read is named; the list never claims to be complete when it is not.
 */
export function BlastRadiusList({ radius, collapseAfter, className }: BlastRadiusListProps) {
  const [expanded, setExpanded] = useState(false);
  const total = radius.entries.length;
  const collapsible = collapseAfter !== undefined && total > collapseAfter;
  const shown = collapsible && !expanded ? radius.entries.slice(0, collapseAfter) : radius.entries;
  return (
    <section data-slot="blast-radius" className={cn("flex flex-col gap-1.5", className)}>
      <h3 className="m-0 text-sm font-semibold text-fg-muted">Blast radius: {total}</h3>
      {radius.effect === "none" && total === 0 ? (
        <p className="m-0 text-sm">No downtime expected</p>
      ) : null}
      {radius.missing.map((m) => (
        <p key={m.source} data-slot="blast-radius-missing" className="m-0 text-sm text-fg-muted">
          {m.reason}
        </p>
      ))}
      {radius.complete ? null : (
        <p className="m-0 text-sm text-fg-muted">This list may be incomplete.</p>
      )}
      <ul className="m-0 list-none divide-y divide-border rounded-md border border-border bg-bg-panel p-0 text-sm">
        {shown.map((e) => (
          <li
            key={e.key}
            data-key={e.key}
            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2"
          >
            <KindIcon kind={e.kind} />
            <span className="font-mono font-medium text-fg">{e.name}</span>
            <span className="text-fg-muted">{RELATION_TEXT[e.relation]}</span>
            <span className="min-w-0 flex-1 basis-60 text-fg">{e.sentence}</span>
          </li>
        ))}
        {collapsible && !expanded ? null : (
          <li className="px-3 py-2 text-fg-muted">
            {radius.untouched === 1
              ? "1 other entity is not touched."
              : `${radius.untouched} other entities are not touched.`}
          </li>
        )}
      </ul>
      {radius.truncated ? (
        <p className="m-0 text-sm text-fg-muted">
          The list stops at {BLAST_RADIUS_MAX} entities; more are affected.
        </p>
      ) : null}
      {collapsible ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="inline-flex h-7 w-fit items-center rounded-md border border-border-strong bg-bg-button px-2.5 font-medium text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {expanded ? "Show fewer" : `Show all ${total}`}
        </button>
      ) : null}
    </section>
  );
}
