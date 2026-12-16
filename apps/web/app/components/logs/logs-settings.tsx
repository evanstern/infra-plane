// Settings > Logs (spec 061, US5): the log store the deployment reads: adapter, language,
// retention and when it was last read. Shown only when a store is configured. Read-only: the store
// and its label mapping come from the deployment file (docs/logs.md).
import { useEffect, useState } from "react";
import { useReportSettingsSection } from "~/components/settings/settings-shell";
import { formatTime, getLogStore, type LogStore } from "~/lib/api";
import { logsState } from "~/lib/settings-states";

export function LogsSettings() {
  const [store, setStore] = useState<LogStore | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getLogStore().then(
      (s) => {
        if (!cancelled) {
          setStore(s);
          setLoaded(true);
        }
      },
      () => {
        if (!cancelled) setLoaded(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  useReportSettingsSection(loaded ? logsState(store) : null);
  if (!store) {
    return <p className="text-sm text-muted-foreground">No log store is configured.</p>;
  }
  const rows: [string, string][] = [
    ["Store", store.name ?? "Unnamed"],
    ["Adapter", store.kind ?? "Unknown"],
    ["Query language", store.language ?? "None"],
    ["Retention", store.retentionDays ? `${store.retentionDays} days` : "Not known"],
    ["Last read", store.lastRead ? formatTime(store.lastRead) : "Not read since start"],
  ];
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {store.error ? (
        <p role="alert" className="text-sm text-destructive">
          {store.error}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        infra-plane only reads this store. Change it in the deployment file (docs/logs.md).
      </p>
    </div>
  );
}
