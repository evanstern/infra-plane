import { CountText } from "@infra-plane/ui/components/ds/count-text";
import { GROUP_LABELS, type InboxGroupId } from "~/lib/inbox";

/**
 * A rank group's heading (additions §4.3): the group's name in `--fg` with its count as text, on
 * `--bg-sunken`. No hue. The accessible name reads "Cannot wait, 2 items".
 */
export function RankHeading({
  group,
  count,
  id,
}: {
  group: InboxGroupId;
  count: number;
  id: string;
}) {
  return (
    <h2
      id={id}
      className="sticky top-0 z-[1] border-b bg-bg-sunken px-4 pt-1.5 pb-1 text-xs font-semibold text-foreground"
    >
      <CountText
        label={GROUP_LABELS[group]}
        count={count}
        describe={(n) => `${n} ${n === 1 ? "item" : "items"}`}
      />
    </h2>
  );
}
