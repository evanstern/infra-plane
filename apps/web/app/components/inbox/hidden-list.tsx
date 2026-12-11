import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatTime } from "@infra-plane/ui/lib/format";
import type { InboxList } from "~/lib/api";

type Hidden = InboxList["hidden"]["snoozed"][number];

/**
 * The "Show" list under the foot line: snoozed items with their end time, dismissed items with
 * their reason, each with an Undo that restores the item and writes an audit entry.
 */
export function HiddenList({
  items,
  busy,
  error,
  onUndo,
}: {
  items: readonly Hidden[];
  busy: boolean;
  error: string | null;
  onUndo: (id: string) => void;
}) {
  return (
    <section aria-label="Snoozed and dismissed" className="border-t">
      {error ? (
        <p role="alert" className="px-4 pt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ul>
        {items.map(({ item, disposition }) => (
          <li key={item.id} className="grid gap-1 border-b px-4 py-2.5 text-sm">
            <span className="flex items-center justify-between gap-2">
              <StatusBadge family={item.pill.family} state={item.pill.state} />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                aria-label={`Undo ${item.title}`}
                onClick={() => onUndo(item.id)}
              >
                Undo
              </Button>
            </span>
            <span className="font-semibold [overflow-wrap:anywhere]">{item.title}</span>
            <span className="text-xs text-fg-muted">
              {disposition.kind === "snooze"
                ? `Snoozed until ${formatTime(disposition.until)}`
                : "Dismissed"}
            </span>
            <span className="text-xs text-fg-muted">{`Reason: ${disposition.reason}`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
