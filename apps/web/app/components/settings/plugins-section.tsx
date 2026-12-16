// Settings → Adapter plugins (spec 126 D8): the out-of-process adapters, one row per plugin with
// its name, the host it is reached at, the ports it fills and the sources that use it. Check asks
// the plugin to describe itself (plugin.describe) and shows its version and ports. Read only: the
// plugins are configured in the realm manifest, never here, and a token is never shown.
import type { PluginCheck, PluginsView, PluginView } from "@infra-plane/contracts";
import { Badge } from "@infra-plane/ui/components/ui/badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { checkPlugin, getPlugins } from "~/lib/api";
import { COULD_NOT_BE_READ, pluginsState } from "~/lib/settings-states";
import { DetailList, RowDialog, RowMark } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

const PORT_LABEL: Record<string, string> = {
  checks: "Health checks",
  logs: "Logs",
  metrics: "Metrics",
  expiry: "Expiry",
};

function Result({ check }: { check: PluginCheck }) {
  if (!check.ok) {
    return (
      <p role="alert" className="text-sm text-destructive" data-slot="plugin-check-result">
        Check failed, {formatTime(check.at)}: {check.error ?? "the plugin did not answer"}
      </p>
    );
  }
  return (
    <p className="text-sm" data-slot="plugin-check-result">
      Describes itself as <code>{check.pluginName}</code> <code>{check.version}</code>, protocol{" "}
      {check.protocol}, offering{" "}
      {check.ports.map((p) => PORT_LABEL[p] ?? p).join(", ") || "no ports"}. Checked{" "}
      {formatTime(check.at)}.
    </p>
  );
}

export function PluginsPanel({
  view,
  csrf,
  onChecked,
}: {
  view: PluginsView;
  csrf: string | null;
  onChecked?: (name: string, check: PluginCheck) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, PluginCheck | string>>({});
  const [details, setDetails] = useState<string | null>(null);
  const detailed = view.plugins.find((p) => p.name === details) ?? null;

  async function check(p: PluginView) {
    setBusy(p.name);
    try {
      const r = await checkPlugin(p.name, csrf);
      setResults((all) => ({ ...all, [p.name]: r }));
      onChecked?.(p.name, r);
    } catch (e) {
      setResults((all) => ({ ...all, [p.name]: e instanceof Error ? e.message : "error" }));
    } finally {
      setBusy(null);
    }
  }

  const checked: Record<string, PluginCheck> = {};
  for (const [name, r] of Object.entries(results)) if (typeof r === "object") checked[name] = r;
  useReportSettingsSection(pluginsState(view, checked));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Adapters that run outside infra-plane, reached by address. A plugin sees only the calls
        infra-plane makes, holds no infra-plane key and cannot write. They are configured in the
        realm manifest; setup is in docs/plugins.md.
      </p>
      <ul aria-label="Adapter plugins" className="divide-y rounded-md border">
        {view.plugins.map((p) => {
          const result = results[p.name];
          const shown = typeof result === "object" ? result : p.lastCheck;
          const failure = typeof result === "string" ? result : shown && !shown.ok ? shown : null;
          return (
            <li
              key={p.name}
              data-testid={`plugin-row-${p.name}`}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2"
            >
              <span className="text-sm font-medium sm:w-48">
                <code>{p.name}</code>{" "}
                <Badge variant="outline" data-slot="out-of-process">
                  out of process
                </Badge>
              </span>
              <span
                data-slot="plugin-version"
                className="min-w-0 flex-1 basis-full text-sm text-muted-foreground sm:basis-0"
              >
                {shown?.ok
                  ? `Reached, v${shown.version}.`
                  : failure
                    ? `Check failed: ${typeof failure === "string" ? failure : (failure.error ?? "the plugin did not answer")}.`
                    : "Not checked yet."}
              </span>
              {failure ? (
                <RowMark kind="fail" text="Fails" />
              ) : shown?.ok ? (
                <RowMark kind="pass" />
              ) : null}
              <span className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void check(p)}
                >
                  Check
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDetails(p.name)}
                >
                  Details
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      {detailed ? (
        <RowDialog open onClose={() => setDetails(null)} title={`Details of ${detailed.name}`}>
          <DetailList
            items={[
              ["Reached at", <code key="h">{detailed.host}</code>],
              [
                "Used by",
                detailed.usedBy.length === 0 ? (
                  <span key="u" className="text-muted-foreground">
                    Not used by any source
                  </span>
                ) : (
                  <ul key="u">
                    {detailed.usedBy.map((u) => (
                      <li key={`${u.port}:${u.source}`}>
                        {PORT_LABEL[u.port] ?? u.port}: <code>{u.source}</code>
                      </li>
                    ))}
                  </ul>
                ),
              ],
            ]}
          />
          {typeof results[detailed.name] === "string" ? (
            <p role="alert" className="text-sm text-destructive">
              {results[detailed.name] as string}
            </p>
          ) : (
              typeof results[detailed.name] === "object"
                ? (results[detailed.name] as PluginCheck)
                : detailed.lastCheck
            ) ? (
            <Result
              check={
                (typeof results[detailed.name] === "object"
                  ? results[detailed.name]
                  : detailed.lastCheck) as PluginCheck
              }
            />
          ) : null}
        </RowDialog>
      ) : null}
    </div>
  );
}

/** Says so, and reports it, when no plugin is configured. */
function EmptyPlugins() {
  useReportSettingsSection({ state: "No plugin is configured.", attention: false });
  return (
    <p className="text-sm text-muted-foreground">
      No adapter plugin is configured. They are set in the realm manifest; setup is in
      docs/plugins.md.
    </p>
  );
}

/** Loads the list and shows it; a deployment with no plugin says so. */
export function PluginsSection({ csrf }: { csrf: string | null }) {
  const [view, setView] = useState<PluginsView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const next = await getPlugins();
        if (live) setView(next);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  useReportSettingsSection(failed && view === null ? COULD_NOT_BE_READ : null);
  if (view !== null && view.plugins.length === 0) return <EmptyPlugins />;
  return (
    <div>
      {view !== null ? (
        <PluginsPanel view={view} csrf={csrf} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {failed ? "The plugin list could not be loaded." : "Loading..."}
        </p>
      )}
    </div>
  );
}
