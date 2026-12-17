// Settings > Sandbox (spec 181, ADR-0136): read-only status of the sandbox port (adapter, limits,
// how many are open, when the reaper last ran) and the list of sandboxes with a Close for each open
// one. There is no way to open one from here: the app opens a sandbox for a plan check, and a
// policy-allowed agent may open one through the service. With IP_SANDBOX unset it says it is off.
import type { SandboxesResponse, SandboxView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { closeSandbox, gateRefusalText, getSandboxes } from "~/lib/api";
import { COULD_NOT_BE_READ } from "~/lib/settings-states";
import { useReportSettingsSection } from "./settings-shell";

function opener(a: SandboxView["opener"]): string {
  return a.kind === "system" ? "the app" : a.kind;
}

function limitsText(s: SandboxView): string {
  const l = s.limits;
  return `${l.cpu} CPU, ${l.memoryMb} MB memory, ${l.diskMb} MB disk`;
}

export function SandboxSection({ csrf }: { csrf: string | null }) {
  const [data, setData] = useState<SandboxesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getSandboxes());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const stuck = data ? data.sandboxes.filter((s) => s.closeError !== null).length : 0;
  useReportSettingsSection(
    data
      ? data.configured
        ? {
            state: `${data.adapter}, ${data.openCount} open of ${data.maxOpen}`,
            attention: stuck > 0,
          }
        : { state: "Off", attention: false }
      : failed
        ? COULD_NOT_BE_READ
        : null,
  );

  async function close(id: string) {
    setBusy(id);
    setError(null);
    try {
      await closeSandbox(id, csrf);
      await load();
    } catch (e) {
      setError(gateRefusalText(e));
    } finally {
      setBusy(null);
    }
  }

  if (!data) return null;
  if (!data.configured) {
    return (
      <p className="text-sm text-muted-foreground" data-slot="sandbox-off">
        Sandboxes are off. Set IP_SANDBOX to turn them on; see docs/sandbox/README.md.
      </p>
    );
  }
  return (
    <div className="space-y-3" data-slot="sandbox">
      <dl
        className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm"
        data-testid="sandbox-status"
      >
        <dt className="text-muted-foreground">Adapter</dt>
        <dd>{data.adapter}</dd>
        {data.detail ? (
          <>
            <dt className="text-muted-foreground">Runtime</dt>
            <dd data-testid="sandbox-detail">{data.detail}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Defaults</dt>
        <dd>
          {data.defaults
            ? `${data.defaults.cpu} CPU, ${data.defaults.memoryMb} MB memory, ${data.defaults.diskMb} MB disk, idle ${data.defaults.idleSec} s`
            : "none"}
        </dd>
        <dt className="text-muted-foreground">Open</dt>
        <dd>
          {data.openCount} of {data.maxOpen}
        </dd>
        <dt className="text-muted-foreground">Last reap</dt>
        <dd>{data.lastReapAt ?? "not yet"}</dd>
        <dt className="text-muted-foreground">Check recipes</dt>
        <dd>{data.recipes}</dd>
      </dl>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {data.sandboxes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sandboxes are open.</p>
      ) : (
        <ul className="divide-y" aria-label="Sandboxes">
          {data.sandboxes.map((s) => (
            <li
              key={s.id}
              data-testid={`sandbox-row-${s.id}`}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{s.purpose}</p>
                <p className="text-muted-foreground">
                  {s.id} - opened by {opener(s.opener)} - {limitsText(s)} -{" "}
                  {s.closedAt ? `closed (${s.closeReason ?? "closed"})` : "open"}
                  {s.closeError ? ` - could not close: ${s.closeError}` : ""}
                </p>
              </div>
              {s.closedAt ? null : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy === s.id}
                  onClick={() => void close(s.id)}
                >
                  Close
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
