import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Hand } from "lucide-react";
import { Link } from "react-router";
import type { InboxItem } from "~/lib/api";
import { inboxItemPath, sinceText } from "~/lib/inbox";
import { NEEDS_YOU_MAX } from "~/lib/needs-you";
import type { UpdateNeed } from "~/lib/stack-overview";

/**
 * "Needs you" under an entity head (spec 142): the entity's open Inbox items, each one line, a
 * title and one fact (how long it has waited), linking into the Inbox item. It is absent when
 * there are none. More than the head lists are one link to the Inbox. `updates` are known image
 * updates (spec 161), each one line linking to where the update is acted on; they follow the items.
 * An update the Inbox already lists as an item (`image.update:<id>`) is that item's line, so it is
 * not listed a second time.
 */
export function NeedsYou({
  items,
  updates: allUpdates = [],
  nowMs = Date.now(),
}: {
  items: readonly InboxItem[];
  updates?: readonly UpdateNeed[];
  nowMs?: number;
}) {
  const listed = new Set(items.map((item) => item.id));
  const updates = allUpdates.filter((u) => !listed.has(`image.update:${u.id}`));
  if (items.length === 0 && updates.length === 0) return null;
  const shown = items.slice(0, NEEDS_YOU_MAX);
  const shownUpdates = updates.slice(0, Math.max(0, NEEDS_YOU_MAX - shown.length));
  const more = items.length + updates.length - shown.length - shownUpdates.length;
  return (
    <section
      aria-labelledby="needs-you-heading"
      data-slot="needs-you"
      className="rounded-md border border-border-strong bg-bg-sunken p-3"
    >
      <h2 id="needs-you-heading" className="flex items-center gap-1.5 text-sm font-semibold">
        <Hand aria-hidden className="size-4 text-[var(--ic-neutral)]" />
        Needs you
      </h2>
      <ul className="mt-2 grid gap-1.5 text-sm">
        {shown.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusBadge family={item.pill.family} state={item.pill.state} />
            <Link
              to={inboxItemPath(item.id)}
              className="font-medium text-[var(--fg-accent)] underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {item.title}
            </Link>
            <span className="text-xs text-muted-foreground">{sinceText(item, nowMs)}</span>
          </li>
        ))}
        {shownUpdates.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              to={u.href}
              className="font-medium text-[var(--fg-accent)] underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {u.title}
            </Link>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <p className="mt-2 text-xs">
          <Link to="/inbox" className="text-[var(--fg-accent)] underline-offset-2 hover:underline">
            {more} more in the Inbox
          </Link>
        </p>
      ) : null}
    </section>
  );
}
