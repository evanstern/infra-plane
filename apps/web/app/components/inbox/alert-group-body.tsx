// The evidence body of alert.group (spec 059): the group's alerts and its last delivery per
// notifier, read from the group view. The item id is `alert.group:<group id>`.
import type { AlertGroupView } from "@infra-plane/contracts";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { getAlertGroup, type InboxItem } from "~/lib/api";

export function AlertGroupBody({ item }: { item: InboxItem }) {
  const groupId = item.id.slice(item.kind.length + 1);
  const [group, setGroup] = useState<AlertGroupView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getAlertGroup(groupId).then(
      (g) => {
        if (!cancelled) setGroup(g);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The alerts could not be read.</p>;
  }
  if (group === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Alerts in this group</h3>
        <ul aria-label="Alerts in this group" className="text-sm">
          {group.alerts.map((a) => (
            <li key={a.id}>
              {a.sender}: {a.name} ({a.status}), seen {a.count} {a.count === 1 ? "time" : "times"},
              last {formatTime(a.lastSeen)}
            </li>
          ))}
          {group.checks.map((c) => (
            <li key={c.id}>
              check {c.name} ({c.state})
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">Pushes</h3>
        {group.deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {group.route === null
              ? "No route matches this group, so nothing was pushed."
              : "Nothing has been pushed for this group yet."}
          </p>
        ) : (
          <ul aria-label="Pushes" className="text-sm">
            {group.deliveries.map((d) => (
              <li key={d.notifier}>
                {d.notifier}: {d.outcome === "sent" ? "sent" : "failed"} {formatTime(d.at)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
