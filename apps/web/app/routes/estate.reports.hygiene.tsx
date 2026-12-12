// The Hygiene report (spec 048 D6), host section: one row per host with its state, the counts and
// when it was collected; under it the key table across hosts. A service section is added here by
// the card that builds it (TASK-46 follow-on).
import type { HygieneKeyRow, HygieneReportView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getHygieneReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { hostHref, hygienePill } from "~/lib/hygiene";
import { useNowMs } from "~/lib/use-now";
import { hygieneReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.hygiene";

export const handle = { view: hygieneReportView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Hygiene - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getHygieneReport());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Hygiene</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function HygieneReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <HygieneReport report={loaderData} />;
}

function HygieneReport({ report }: { report: HygieneReportView }) {
  const nowMs = useNowMs() || Date.now();
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Hygiene</h1>
      {report.configured ? (
        <>
          <HostsSection report={report} nowMs={nowMs} />
          <KeysSection keys={report.keys} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Host hygiene is not configured (see docs/host-hygiene.md).
        </p>
      )}
    </section>
  );
}

function HostsSection({ report, nowMs }: { report: HygieneReportView; nowMs: number }) {
  return (
    <section aria-label="Hosts" className="space-y-2">
      <h2 className="text-lg font-semibold">Hosts</h2>
      {report.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hosts are set up for hygiene.</p>
      ) : (
        <Table aria-label="Hosts">
          <TableHeader>
            <TableRow>
              <TableHead>Host</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Updates</TableHead>
              <TableHead>Security</TableHead>
              <TableHead>Reboot</TableHead>
              <TableHead>Accounts</TableHead>
              <TableHead>Keys</TableHead>
              <TableHead>Last collected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.rows.map((r) => (
              <TableRow key={r.entity}>
                <TableCell className="font-medium">
                  <Link
                    to={`${hostHref(r.entity)}/health`}
                    className="underline-offset-2 hover:underline"
                  >
                    {r.name ?? r.entity}
                  </Link>
                </TableCell>
                <TableCell>
                  <StatusBadge {...hygienePill(r.state)} />
                </TableCell>
                <TableCell>{r.updates ? r.updates.pending : "-"}</TableCell>
                <TableCell>{r.updates ? r.updates.security : "-"}</TableCell>
                <TableCell>{r.reboot ? (r.reboot.required ? "yes" : "no") : "-"}</TableCell>
                <TableCell>{r.accounts ?? "-"}</TableCell>
                <TableCell>{r.keys ?? "-"}</TableCell>
                <TableCell>
                  {r.collectedAt ? formatAgo(r.collectedAt, nowMs) : "never"}
                  {r.lastAttempt?.error ? (
                    <span className="text-muted-foreground">
                      {" "}
                      · last try: {r.lastAttempt.error}
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

function KeysSection({ keys }: { keys: readonly HygieneKeyRow[] }) {
  return (
    <section aria-label="SSH keys across hosts" className="space-y-2">
      <h2 className="text-lg font-semibold">SSH keys across hosts</h2>
      {keys.length === 0 ? (
        <p className="text-sm text-muted-foreground">No SSH keys have been collected.</p>
      ) : (
        <Table aria-label="SSH keys across hosts">
          <TableHeader>
            <TableRow>
              <TableHead>Fingerprint</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Comment</TableHead>
              <TableHead>Hosts</TableHead>
              <TableHead>Held by</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map((k) => (
              <TableRow key={k.fingerprint}>
                <TableCell className="mono break-all">{k.fingerprint}</TableCell>
                <TableCell className="mono">{k.type}</TableCell>
                <TableCell>{k.comment}</TableCell>
                <TableCell>{k.hostCount}</TableCell>
                <TableCell>
                  <ul className="space-y-0.5">
                    {k.hosts.map((h) => (
                      <li key={h.entity}>
                        <Link
                          to={`${hostHref(h.entity)}/health`}
                          className="underline-offset-2 hover:underline"
                        >
                          {h.name ?? h.entity}
                        </Link>{" "}
                        <span className="mono text-muted-foreground">{h.accounts.join(", ")}</span>
                      </li>
                    ))}
                  </ul>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
