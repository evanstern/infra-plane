// The evidence body of the check kinds (spec 045): the check's recent results, newest first. The
// item names the check by its id (`<kind>:<check id>`); the results come from the Health report.
import type { HealthCheckView } from "@infra-plane/contracts";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { getHealthReport, type InboxItem } from "~/lib/api";

const SHOWN = 10;

type Loaded = { check: HealthCheckView | null } | null;

export function CheckHistoryBody({ item }: { item: InboxItem }) {
  const checkId = item.id.slice(item.kind.length + 1);
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getHealthReport().then(
      (r) => {
        if (!cancelled) setLoaded({ check: r.checks.find((c) => c.id === checkId) ?? null });
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [checkId]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The recent results could not be read.</p>;
  }
  if (loaded === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (loaded.check === null) {
    return (
      <p className="text-sm text-muted-foreground">
        The check is no longer in the report, so it has no recent results to show.
      </p>
    );
  }
  const history = loaded.check.history.slice(0, SHOWN);
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">Recent results</h3>
      {history.length === 0 ? (
        <p className="text-sm text-muted-foreground">The monitor has reported no results.</p>
      ) : (
        <ul aria-label="Recent results" className="text-sm">
          {history.map((r) => (
            <li key={r.at}>
              {formatTime(r.at)}: {r.success ? "passed" : "failed"}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
