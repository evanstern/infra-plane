// The evidence body of `storage.will-fill` (spec 060): the chart block of the item's own payload,
// the samples with the dashed forecast and the total as the threshold. The server built the chart,
// so what the Inbox shows is what the Share page draws.
import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
import type { InboxItem } from "~/lib/api";

export function StorageWillFillBody({ item }: { item: InboxItem }) {
  if (item.body?.kind !== "chart") {
    return (
      <p className="text-sm text-muted-foreground">
        No samples have been recorded yet, so there is no chart.
      </p>
    );
  }
  return (
    <section className="space-y-1" data-slot="storage-will-fill-body">
      <h3 className="text-sm font-semibold">Capacity and forecast</h3>
      <ChartBlock payload={item.body.chart} />
    </section>
  );
}
