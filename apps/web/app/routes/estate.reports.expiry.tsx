// The Expiry report (spec 065 D10, SPEC 7.3, spec 159): certificates, domains and VPN keys soonest
// first, then tunnels, each row saying when it ends in words. Each source that failed is named, with when it last read.
import type { ExpiryItemView, ExpiryReportView, ExpiryTunnelView } from "@infra-plane/contracts";
import { Cable, Globe, KeyRound, ShieldCheck } from "lucide-react";
import { RenewArrival, RenewButton } from "~/components/expiry/renew-links";
import { ReportFrame, ReportRows } from "~/components/reports/report-frame";
import { ReportRow } from "~/components/reports/report-row";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getExpiryReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { ERROR_TEXT, KIND_LABEL } from "~/lib/expiry";
import {
  expirySentence,
  itemNeedsYou,
  itemWords,
  sortedItems,
  tunnelNeedsYou,
  tunnelWords,
} from "~/lib/expiry-words";
import { checkRowHref } from "~/lib/health-words";
import { useNowMs } from "~/lib/use-now";
import { expiryReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.expiry";

export const handle = { view: expiryReportView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Expiry - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(async () => ({ report: await getExpiryReport() }));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Expiry</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function ExpiryReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <ExpiryReport report={loaderData.report} />;
}

const KIND_ICON = { certificate: ShieldCheck, domain: Globe, "vpn-key": KeyRound } as const;

function ExpiryReport({ report }: { report: ExpiryReportView }) {
  const nowMs = useNowMs() || Date.now();
  if (!report.configured) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Expiry</h1>
        <p className="text-sm text-muted-foreground">
          No expiry source is configured. Set IP_EXPIRY_FILE (see docs/expiry.md) to watch
          certificates, domains, VPN keys and tunnels here.
        </p>
      </section>
    );
  }
  const items = sortedItems(report);
  const needItems = items.filter(itemNeedsYou);
  const needTunnels = report.tunnels.filter(tunnelNeedsYou);

  const itemRow = (i: ExpiryItemView, showWhy: boolean) => (
    <ReportRow
      key={i.id}
      subject={i.id}
      href={checkRowHref(i.entity)}
      icon={KIND_ICON[i.kind]}
      iconLabel={KIND_LABEL[i.kind]}
      name={<span className="mono">{i.subject}</span>}
      why={showWhy ? itemWords(i) : undefined}
      trailing={showWhy ? undefined : itemWords(i)}
      flagged={itemNeedsYou(i)}
      stale={i.stale}
      action={
        i.renewable === true && i.kind === "certificate" ? (
          <RenewButton itemId={i.id} subject={i.subject} />
        ) : undefined
      }
    />
  );
  const tunnelRow = (t: ExpiryTunnelView, showWhy: boolean) => (
    <ReportRow
      key={t.id}
      subject={t.id}
      href={checkRowHref(t.entity)}
      icon={Cable}
      iconLabel="Tunnel"
      name={<span className="mono">{t.subject}</span>}
      why={showWhy ? tunnelWords(t, nowMs) : undefined}
      trailing={showWhy ? undefined : tunnelWords(t, nowMs)}
      flagged={tunnelNeedsYou(t)}
      stale={t.stale}
    />
  );
  const notRead = report.readAt === null;
  return (
    <ReportFrame
      title="Expiry"
      sentence={notRead ? "Nothing has been read yet." : expirySentence(report)}
      readAt={report.readAt}
      sources={report.sources.map((s) => ({
        name: s.name,
        reachable: s.ok,
        lastReadAt: s.lastGoodAt,
        detail: s.ok
          ? undefined
          : s.error
            ? `${s.name} ${ERROR_TEXT[s.error]}`
            : "could not be read",
      }))}
      nowMs={nowMs}
      needsCount={needItems.length + needTunnels.length}
      allCount={items.length + report.tunnels.length}
      sourcesTestId="expiry-sources"
      aside={
        <>
          <RenewArrival />
          {notRead ? null : (
            <p className="text-sm text-muted-foreground">
              Notice windows: certificates {report.windows.certificate.noticeDays} days, domains{" "}
              {report.windows.domain.noticeDays} days, VPN keys{" "}
              {report.windows["vpn-key"].noticeDays} days. A tunnel is down when it is offline and
              was last seen more than {report.tunnelDownAfterMinutes} minutes ago.
            </p>
          )}
        </>
      }
      needs={
        <ReportRows>
          {needItems.map((i) => itemRow(i, true))}
          {needTunnels.map((t) => tunnelRow(t, true))}
        </ReportRows>
      }
      all={
        <ReportRows>
          {items.map((i) => itemRow(i, false))}
          {report.tunnels.map((t) => tunnelRow(t, false))}
        </ReportRows>
      }
      emptyAll={
        notRead
          ? "The first reading comes with the next Collect expiry readings run (Automation, Schedules)."
          : "Nothing that expires was found."
      }
    />
  );
}
