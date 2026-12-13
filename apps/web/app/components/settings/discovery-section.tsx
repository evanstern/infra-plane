// Settings > Discovery and source of truth (spec 129): each discovery instance with its last read and
// error word, the scan allow list with "Scan now" (which opens a plan, never scans), and the source
// of truth with its last import and "Import now" (a read-only import). Absent without discovery. No
// URL, address of a probe target or credential appears here; subnets are the operator's own list.
import type { DiscoveryStatusView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  createNetworkScanPlan,
  getDiscoveryStatus,
  importDiscovery,
  observeDiscovery,
  planPath,
} from "~/lib/api";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");
const when = (iso: string | null): string => (iso ? formatTime(iso) : "never");

export function DiscoverySection({ csrf }: { csrf: string | null }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<DiscoveryStatusView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getDiscoveryStatus().then(
      (s) => setStatus(s),
      () => setStatus(null),
    );
  }, []);
  useEffect(load, [load]);

  if (!status?.configured) return null;

  async function run(what: string, fn: () => Promise<unknown>) {
    setBusy(what);
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  const scan = (cidr: string, probes: readonly string[]) =>
    run(`scan:${cidr}`, async () => {
      const plan = await createNetworkScanPlan(cidr, probes, csrf);
      await navigate(planPath(plan.id));
    });

  const sot = status.sourceOfTruth;
  return (
    <Card data-slot="discovery-settings">
      <CardHeader>
        <CardTitle>
          <h2>Discovery and source of truth</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <p className="text-muted-foreground">
          {status.counts.unknown} unadopted, {status.counts.adopted} adopted,{" "}
          {status.counts.ignored} ignored. A device not seen for {status.forgetDays} days is
          forgotten.
        </p>
        <section aria-label="Discovery instances" className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">Instances</h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void run("observe", () => observeDiscovery(csrf))}
            >
              {busy === "observe" ? "Reading..." : "Refresh now"}
            </Button>
          </div>
          <ul className="m-0 list-none space-y-1 p-0">
            {status.instances.map((i) => (
              <li key={i.name} className="flex flex-wrap items-center gap-2">
                <span className="mono">{i.name}</span>
                <span className="text-muted-foreground">{i.kind}</span>
                <span className="text-muted-foreground">last read {when(i.lastObserveAt)}</span>
                {i.error ? (
                  <span role="status" className="text-destructive">
                    failed: {i.error}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Scan subnets" className="space-y-2">
          <h3 className="font-semibold">Scan subnets</h3>
          {status.subnets.length === 0 ? (
            <p className="text-muted-foreground">
              No subnet is on the scan allow list. Discovery stays passive.
            </p>
          ) : (
            <ul className="m-0 list-none space-y-1 p-0">
              {status.subnets.map((s) => (
                <li key={s.cidr} className="flex flex-wrap items-center gap-2">
                  <span className="mono">{s.cidr}</span>
                  <span className="text-muted-foreground">
                    {s.probes.join(" and ")} via {s.instance}, last scanned {when(s.lastScanAt)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    aria-label={`Scan ${s.cidr} now`}
                    onClick={() => void scan(s.cidr, s.probes)}
                  >
                    {busy === `scan:${s.cidr}` ? "Planning..." : "Scan now"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Source of truth" className="space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">Source of truth</h3>
            {sot ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void run("import", () => importDiscovery(csrf))}
              >
                {busy === "import" ? "Importing..." : "Import now"}
              </Button>
            ) : null}
          </div>
          {sot ? (
            <p data-slot="sot-status">
              <span className="mono">{sot.name}</span> ({sot.kind}): last import{" "}
              {when(sot.lastImportAt)}, {sot.devices} devices, {sot.addresses} addresses,{" "}
              {sot.prefixes} prefixes
              {sot.error ? <span className="text-destructive"> (failed: {sot.error})</span> : null}
            </p>
          ) : (
            <p className="text-muted-foreground">No source of truth is configured.</p>
          )}
        </section>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
