// The evidence body of drill.leftover (spec 049 D7): the target left behind, its id, and the plan
// whose teardown failed, if any. All of it comes from the item itself.
import { Link } from "react-router";
import type { InboxItem } from "~/lib/api";

export function DrillLeftoverBody({ item }: { item: InboxItem }) {
  const planHref = item.secondary?.href.startsWith("/plans/") ? item.secondary.href : null;
  return (
    <section className="space-y-1 text-sm">
      <h3 className="font-semibold">Left behind</h3>
      <p>
        <span className="mono">{item.entity?.name ?? "A drill VM"}</span> (target{" "}
        <span className="mono">{item.entity?.id ?? "unknown"}</span>)
      </p>
      {planHref ? (
        <p>
          Its tear-down failed in{" "}
          <Link to={planHref} className="underline underline-offset-2">
            The drill plan
          </Link>
          .
        </p>
      ) : (
        <p className="text-muted-foreground">No drill is using it.</p>
      )}
    </section>
  );
}
