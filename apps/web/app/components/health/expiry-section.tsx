// The Expiry section of the Health tab (spec 065 D10): what expires on this entity and its
// tunnels, soonest first. It reads the report itself and shows nothing for an entity that has no
// item, or when the read fails, so a tab with no expiry looks as before.
import type { ExpiryReportView } from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ItemsTable, TunnelsTable } from "~/components/expiry/expiry-tables";
import { getExpiryReport } from "~/lib/api";
import { EXPIRY_REPORT_ADDRESS, itemsFor, tunnelsFor } from "~/lib/expiry";

export function ExpirySection({
  entity,
  nowMs,
}: {
  /** One entity key, or several (a service also answers for the place it runs on). */
  entity: string | readonly string[];
  nowMs: number;
}) {
  const [report, setReport] = useState<ExpiryReportView | null>(null);
  useEffect(() => {
    let cancelled = false;
    getExpiryReport().then(
      (r) => {
        if (!cancelled) setReport(r);
      },
      () => {
        // A failed read shows nothing: the rest of the tab stands on its own.
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  if (report === null) return null;
  const keys = typeof entity === "string" ? [entity] : entity;
  const items = keys.flatMap((k) => itemsFor(report, k));
  const tunnels = keys.flatMap((k) => tunnelsFor(report, k));
  if (items.length === 0 && tunnels.length === 0) return null;
  return (
    <section aria-labelledby="health-expiry" className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 id="health-expiry" className="text-lg font-semibold">
          Expiry
        </h2>
        <Link
          to={EXPIRY_REPORT_ADDRESS}
          className="text-sm text-[var(--fg-accent)] underline-offset-2 hover:underline"
        >
          Expiry report
        </Link>
      </div>
      {items.length > 0 ? <ItemsTable items={items} nowMs={nowMs} showEntity={false} /> : null}
      {tunnels.length > 0 ? (
        <TunnelsTable tunnels={tunnels} nowMs={nowMs} showEntity={false} />
      ) : null}
    </section>
  );
}
