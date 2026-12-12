// The evidence body of incident.open (spec 066 D5): the chart of the first member that has one.
// The member alerts and their events are the item's evidence rows; the incident page has the rest.
import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
import type { InboxItem } from "~/lib/api";

export function IncidentOpenBody({ item }: { item: InboxItem }) {
  if (item.body?.kind !== "chart") return null;
  return (
    <section className="space-y-1" data-slot="incident-open-body">
      <h3 className="text-sm font-semibold">Chart of the first member</h3>
      <ChartBlock payload={item.body.chart} />
    </section>
  );
}
