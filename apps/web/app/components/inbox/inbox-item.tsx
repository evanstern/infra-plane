import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { cn } from "@infra-plane/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router";
import type { InboxItem } from "~/lib/api";
import { inboxItemPath, sinceText } from "~/lib/inbox";

/**
 * One row of the list (additions §4.3): the state pill, the title, the entity in mono, since with
 * its word, and the next action as a quiet label. The whole row is one link to the evidence view.
 * `selected` is the item the evidence view shows.
 */
export function InboxRow({
  item,
  selected,
  picked = false,
  nowMs,
}: {
  item: InboxItem;
  selected: boolean;
  /** Picked by the assistant (`ui.select`): marked in the list, not opened. */
  picked?: boolean;
  nowMs: number;
}) {
  return (
    <li data-picked={picked ? "" : undefined}>
      <Link
        to={inboxItemPath(item.id)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "grid gap-1 border-b border-l-[3px] border-l-transparent px-4 py-2.5 text-foreground no-underline outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
          (selected || picked) && "border-l-ring bg-[var(--bg-selected)]",
        )}
      >
        <span className="flex items-center justify-between gap-2">
          <StatusBadge family={item.pill.family} state={item.pill.state} />
          <span className="text-xs whitespace-nowrap text-fg-muted">{sinceText(item, nowMs)}</span>
        </span>
        <span className="font-semibold [overflow-wrap:anywhere]">{item.title}</span>
        <span className="flex items-center justify-between gap-2 text-xs">
          <span className="mono min-w-0 truncate text-fg-muted">{item.entity.name}</span>
          <span className="inline-flex items-center gap-0.5 font-medium whitespace-nowrap text-fg-accent">
            {item.action.label}
            <ChevronRight aria-hidden className="size-3" />
          </span>
        </span>
      </Link>
    </li>
  );
}
