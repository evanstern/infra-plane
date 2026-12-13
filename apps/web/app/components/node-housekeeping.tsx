// The node Overview's Housekeeping panel (spec 110): pending updates, physical disks and the
// firewall state of a hypervisor node, and the "Refresh update list" plan. Nothing runs from here:
// the button creates a `node.updates.refresh` plan and lands on its page, where an operator
// approves it. Installing updates is out of scope.
import type { HousekeepingCheckState, NodeHousekeepingView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { createNodeRefreshPlan, planPath } from "~/lib/api";
import { formatBytes } from "~/lib/resources";

const STATE_WORD: Record<HousekeepingCheckState, string> = {
  up: "OK",
  degraded: "Degraded",
  down: "Failed",
  unknown: "Unknown",
};

/** The state as a word with a leading mark, so it never rests on colour alone. */
function StateWord({ state }: { state: HousekeepingCheckState }) {
  const mark = state === "up" ? "✓" : state === "unknown" ? "?" : "!";
  const tone =
    state === "up" || state === "unknown"
      ? "text-muted-foreground"
      : "font-medium text-destructive";
  return (
    <span data-state={state} className={tone}>
      {mark} {STATE_WORD[state]}
    </span>
  );
}

const onOff = (v: boolean | null): string => (v === null ? "unknown" : v ? "on" : "off");

export function NodeHousekeeping({ view }: { view: NodeHousekeepingView }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const created = await createNodeRefreshPlan(view.node, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  const u = view.updates;
  // The updates check says why the list is missing (for a refusal it names the missing right).
  const updatesDetail = view.checks.find((c) => c.name === "updates")?.detail ?? null;
  return (
    <Card data-slot="node-housekeeping" role="region" aria-label="Housekeeping">
      <CardHeader>
        <CardTitle>
          <h2>Housekeeping</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {view.canRefresh ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh()}>
              Refresh update list
            </Button>
            <span className="text-sm text-muted-foreground">
              Plans a refresh of the package lists; nothing is installed.
            </span>
            {error ? (
              <span role="alert" className="text-sm text-destructive">
                {error}
              </span>
            ) : null}
          </div>
        ) : null}

        <section aria-label="Pending updates" className="space-y-2">
          <h3 className="font-medium">
            Pending updates
            {u ? ` (${u.pending}, ${u.security} security)` : ""}
          </h3>
          {u === null ? (
            <p className="text-sm text-muted-foreground">
              {updatesDetail === null ? (
                "Not read yet."
              ) : (
                <>
                  <StateWord state="unknown" /> {updatesDetail}
                </>
              )}
            </p>
          ) : u.pending === 0 ? (
            <p className="text-sm text-muted-foreground">No packages are waiting for an update.</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Package</TableHead>
                    <TableHead>Current</TableHead>
                    <TableHead>New</TableHead>
                    <TableHead>Security</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {u.packages.map((p) => (
                    <TableRow key={p.name}>
                      <TableCell className="font-mono">{p.name}</TableCell>
                      <TableCell className="font-mono">{p.currentVersion ?? "none"}</TableCell>
                      <TableCell className="font-mono">{p.newVersion}</TableCell>
                      <TableCell>{p.security ? "yes" : "no"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {u.truncated ? (
                <p className="text-sm text-muted-foreground">
                  Showing the first {u.packages.length} of {u.pending} packages.
                </p>
              ) : null}
            </>
          )}
        </section>

        <section aria-label="Disks" className="space-y-2">
          <h3 className="font-medium">Disks</h3>
          {view.disks === null ? (
            <p className="text-sm text-muted-foreground">Not read yet.</p>
          ) : view.disks.length === 0 ? (
            <p className="text-sm text-muted-foreground">The host reports no physical disks.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>SMART</TableHead>
                  <TableHead>Wearout</TableHead>
                  <TableHead>State</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.disks.map((d) => (
                  <TableRow key={d.device} data-disk={d.device}>
                    <TableCell className="font-mono">{d.device}</TableCell>
                    <TableCell>{d.model ?? "unknown"}</TableCell>
                    <TableCell>{d.kind}</TableCell>
                    <TableCell>
                      {d.sizeBytes === null ? "unknown" : formatBytes(d.sizeBytes)}
                    </TableCell>
                    <TableCell>{d.smart}</TableCell>
                    <TableCell>
                      {d.wearoutPct === null ? "not reported" : `${d.wearoutPct}% used`}
                    </TableCell>
                    <TableCell>
                      <StateWord state={d.state} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="text-xs text-muted-foreground">
            A disk at {view.wearoutPct}% of its rated life used or more is degraded.
          </p>
        </section>

        <section aria-label="Firewall" className="space-y-2">
          <h3 className="font-medium">Firewall</h3>
          {view.firewall === null ? (
            <p className="text-sm text-muted-foreground">Not read yet.</p>
          ) : (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Cluster</dt>
              <dd>{onOff(view.firewall.cluster)}</dd>
              <dt className="text-muted-foreground">Node</dt>
              <dd>{onOff(view.firewall.node)}</dd>
            </dl>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
