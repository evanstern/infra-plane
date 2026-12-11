import type { StatPayload } from "@infra-plane/contracts";

/**
 * Up to four numbers, each with its label (spec 041). Figures are in --fg, never in a state hue:
 * what a count means is said in the reading line, not by colour. The grid is two by two
 * until the frame is 32rem wide, then four across.
 */
export function StatBlock({ payload }: { payload: StatPayload }) {
  return (
    <div className="@container min-w-0">
      <dl data-slot="stat-block" className="m-0 grid grid-cols-2 gap-px bg-border @lg:grid-cols-4">
        {payload.stats.map((s) => (
          <div key={s.label} data-slot="stat" className="min-w-0 bg-bg-panel px-2.5 py-2">
            <dt className="text-sm text-fg-muted [overflow-wrap:anywhere]">{s.label}</dt>
            <dd className="m-0 text-xl leading-tight font-semibold text-fg tabular-nums">
              <span className="mono">{s.value.toLocaleString("en-US")}</span>
              {s.unit ? (
                <span className="ml-1 text-sm font-normal text-fg-muted">{s.unit}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
