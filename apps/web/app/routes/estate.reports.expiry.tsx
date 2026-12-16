// The Expiry report (spec 065 D10, SPEC 7.3): certificates, domains and VPN keys soonest first,
// then tunnels. Each source that failed is named, with when it last read.
import type { ExpiryReportView } from "@infra-plane/contracts";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { ItemsTable, TunnelsTable } from "~/components/expiry/expiry-tables";
import { RenewArrival } from "~/components/expiry/renew-links";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getExpiryReport, isSignedOut, loadSignedIn } from "~/lib/api";
import { ERROR_TEXT, failingSources } from "~/lib/expiry";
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
  // The server sends soonest first; sorting again keeps the page right if a source order changes.
  const items = [...report.items].sort(
    (a, b) => Date.parse(a.notAfter) - Date.parse(b.notAfter) || a.id.localeCompare(b.id),
  );
  const failing = failingSources(report);
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Expiry</h1>
      <RenewArrival />
      {failing.map((s) => (
        <p
          key={s.name}
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Source {s.name} {s.error ? ERROR_TEXT[s.error] : "could not be read"}. Showing its last
          read
          {s.lastGoodAt ? `, ${formatAgo(s.lastGoodAt, nowMs)}` : ", which never succeeded"}.
        </p>
      ))}
      {report.readAt === null ? (
        <p className="text-sm text-muted-foreground">
          Nothing has been read yet. The first reading comes with the next Collect expiry readings
          run (Automation, Schedules).
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Last read {formatAgo(report.readAt, nowMs)}. Notice windows: certificates{" "}
            {report.windows.certificate.noticeDays} days, domains {report.windows.domain.noticeDays}{" "}
            days, VPN keys {report.windows["vpn-key"].noticeDays} days.
          </p>
          <section aria-labelledby="expiry-items" className="space-y-2">
            <h2 id="expiry-items" className="text-lg font-semibold">
              Certificates, domains and keys
            </h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing that expires was found.</p>
            ) : (
              <ItemsTable items={items} nowMs={nowMs} />
            )}
          </section>
          {report.tunnels.length > 0 ? (
            <section aria-labelledby="expiry-tunnels" className="space-y-2">
              <h2 id="expiry-tunnels" className="text-lg font-semibold">
                Tunnels
              </h2>
              <p className="text-sm text-muted-foreground">
                A tunnel is down when it is offline and was last seen more than{" "}
                {report.tunnelDownAfterMinutes} minutes ago.
              </p>
              <TunnelsTable tunnels={report.tunnels} nowMs={nowMs} />
            </section>
          ) : null}
        </>
      )}
    </section>
  );
}
