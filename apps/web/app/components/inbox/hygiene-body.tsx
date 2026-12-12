// The evidence body of hygiene.attention (spec 048 D6): the host's pending updates, security ones
// first, and its reboot reason. The item's entity names the host; the facts come from its hygiene.
import type { HygieneEntityView } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { getHygieneEntity, type InboxItem } from "~/lib/api";

const SHOWN = 10;

export function HygieneBody({ item }: { item: InboxItem }) {
  const entity = item.entity ? `${item.entity.kind}:${item.entity.id}` : null;
  const [view, setView] = useState<HygieneEntityView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (entity === null) return;
    let cancelled = false;
    getHygieneEntity(entity).then(
      (v) => {
        if (!cancelled) setView(v);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [entity]);

  if (entity === null || failed) {
    return <p className="text-sm text-muted-foreground">The host's facts could not be read.</p>;
  }
  if (view === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  const facts = view.facts;
  if (facts === null) {
    return <p className="text-sm text-muted-foreground">The host has no collected facts now.</p>;
  }
  const items = facts.updates?.items ?? [];
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">Pending updates</h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No updates are listed by name.</p>
      ) : (
        <ul aria-label="Pending updates" className="text-sm">
          {items.slice(0, SHOWN).map((u) => (
            <li key={`${u.name}:${u.version}`}>
              <span className="mono">{u.name}</span> {u.version}
              {u.security ? " (security)" : ""}
            </li>
          ))}
        </ul>
      )}
      {items.length > SHOWN ? (
        <p className="text-sm text-muted-foreground">
          and {items.length - SHOWN} more on the Health tab
        </p>
      ) : null}
      {facts.reboot?.required ? (
        <p className="text-sm">
          Reboot required{facts.reboot.reason ? `: ${facts.reboot.reason}` : ""}
        </p>
      ) : null}
    </section>
  );
}
