// The Hygiene report (spec 048 D6, spec 159), host section: one row per host saying in words what is
// pending and when it was collected; under All, the key table across hosts. A service section is added here by
// the card that builds it (TASK-46 follow-on).
import type { HygieneKeyRow, HygieneReportView, HygieneRow } from "@infra-plane/contracts";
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
import { Server } from "lucide-react";
import { Link } from "react-router";
import { ReportFrame, ReportRows } from "~/components/reports/report-frame";
import { ReportRow } from "~/components/reports/report-row";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getHygieneReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { hostHref, hygienePill } from "~/lib/hygiene";
import { hygieneNeeds, hygieneSentence, hygieneWords } from "~/lib/hygiene-words";
import { latestRead } from "~/lib/report-shape";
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
  if (!report.configured) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Hygiene</h1>
        <p className="text-sm text-muted-foreground">
          Host hygiene is not configured (see docs/host-hygiene.md).
        </p>
      </section>
    );
  }
  const needs = hygieneNeeds(report.rows);
  const readAt = latestRead(report.rows.map((r) => r.collectedAt));
  const list = (rows: readonly HygieneRow[]) => (
    <ReportRows>
      {rows.map((r) => {
        const why = hygieneWords(r, nowMs);
        return (
          <ReportRow
            key={r.entity}
            subject={r.entity}
            href={`${hostHref(r.entity)}/health`}
            icon={Server}
            iconLabel="Host"
            name={r.name ?? r.entity}
            why={why || undefined}
            flagged={needs.includes(r)}
            trailing={
              <span className="inline-flex items-center gap-2">
                <StatusBadge {...hygienePill(r.state)} />
                {r.collectedAt ? `Collected ${formatAgo(r.collectedAt, nowMs)}` : "Never collected"}
              </span>
            }
          />
        );
      })}
    </ReportRows>
  );
  return (
    <ReportFrame
      title="Hygiene"
      sentence={hygieneSentence(report.rows, needs.length)}
      readAt={readAt}
      sources={[]}
      noSourcesText={
        readAt
          ? `Newest collection ${formatAgo(readAt, nowMs)}, from ${report.rows.length} ${report.rows.length === 1 ? "host" : "hosts"}`
          : "Nothing collected yet"
      }
      sourcesTestId="hygiene-sources"
      nowMs={nowMs}
      needsCount={needs.length}
      allCount={report.rows.length}
      needs={list(needs)}
      all={
        <div className="space-y-6">
          {list(report.rows)}
          <KeysSection keys={report.keys} />
        </div>
      }
      emptyAll="No hosts are set up for hygiene."
    />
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
