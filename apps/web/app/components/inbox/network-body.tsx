// The evidence body of network.out-of-sync (spec 074): the rows of the instance that differ from
// the repository's declarations. The item id carries the instance (`network.out-of-sync:<id>`); the
// rows come from the routes or records read. Names, states and declared and live text only.
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { useEffect, useState } from "react";
import { getNetworkRecords, getNetworkRoutes, type InboxItem } from "~/lib/api";

interface Row {
  name: string;
  type?: string;
  state: string;
}

interface Loaded {
  kind: "proxy" | "dns";
  rows: Row[];
  problem: string | null;
}

export function NetworkOutOfSyncBody({ item }: { item: InboxItem }) {
  const instance = item.id.slice(item.kind.length + 1);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const routes = await getNetworkRoutes(instance);
      if (routes.sources.some((s) => s.instance === instance)) {
        return { kind: "proxy", rows: routes.rows, ok: routes.sources.every((s) => s.ok) } as const;
      }
      const records = await getNetworkRecords(instance);
      return { kind: "dns", rows: records.rows, ok: records.sources.every((s) => s.ok) } as const;
    })().then(
      (r) => {
        if (!cancelled) {
          setLoaded({
            kind: r.kind,
            rows: r.rows.filter((x) => x.state !== "in-sync"),
            problem: r.ok
              ? null
              : "The instance could not be read just now, so its rows are unknown.",
          });
        }
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [instance]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The instance could not be read.</p>;
  }
  if (loaded === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (loaded.problem) return <p className="text-sm text-muted-foreground">{loaded.problem}</p>;
  if (loaded.rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Everything matches the repository now, so there is nothing more to show.
      </p>
    );
  }
  const what = loaded.kind === "proxy" ? "routes" : "DNS records";
  return (
    <section data-slot="network-out-of-sync-body" className="space-y-2">
      <h3 className="text-sm font-semibold">
        The {what} that differ on <span className="mono">{instance}</span>
      </h3>
      <ul aria-label={`Out of sync ${what}`} className="m-0 list-none space-y-1 p-0 text-sm">
        {loaded.rows.map((r) => (
          <li key={`${r.name} ${r.type ?? ""}`} className="flex flex-wrap items-center gap-2">
            <span className="mono">{r.name}</span>
            {r.type ? <span className="mono text-muted-foreground">{r.type}</span> : null}
            <StatusBadge family="Network" state={r.state} />
          </li>
        ))}
      </ul>
    </section>
  );
}
