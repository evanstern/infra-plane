// The engine page's Health tab (spec 085 D5, SPEC 7.4): a 24-hour reachability strip, one row per
// call type and a note on engine-side metrics. Built only from infra-plane's own call records; the
// strip has a text equivalent that lists every half-hour that was not "answered".
import type { EngineHealth, HealthCellState } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatAgo } from "@infra-plane/ui/lib/format";
import {
  CELL_WORDS,
  countingFromText,
  NO_METRICS_TEXT,
  OP_LABEL,
  outcomeState,
  stripText,
} from "~/lib/engines";

const CELL_CLASS: Record<HealthCellState, string> = {
  answered: "bg-chart-1",
  slow: "bg-chart-1/40",
  failed: "bg-bg-danger",
  "no-calls": "bg-border",
};

export function EngineHealthView({ data, nowMs }: { data: EngineHealth; nowMs?: number }) {
  const now = nowMs ?? Date.now();
  const text = stripText(data);
  return (
    <div className="space-y-6">
      <Card data-slot="reachability">
        <CardHeader>
          <CardTitle>
            <h2>Reachability</h2>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            The last 24 hours in half-hours, from the searches infra-plane recorded. Slow means the
            median search took over {data.slowLimitMs} ms.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div
            data-slot="reachability-strip"
            role="img"
            aria-label={text.summary}
            className="flex h-8 gap-px"
          >
            {data.cells.map((c) => (
              <div
                key={c.start}
                data-slot="strip-cell"
                data-state={c.state}
                title={`${c.start}: ${CELL_WORDS[c.state]}`}
                className={`min-w-0 flex-1 ${CELL_CLASS[c.state]}`}
              />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-4 text-sm text-muted-foreground" aria-hidden="true">
            {(["answered", "slow", "failed", "no-calls"] as const).map((s) => (
              <li key={s} className="flex items-center gap-1">
                <span className={`inline-block size-3 ${CELL_CLASS[s]}`} />
                {CELL_WORDS[s]}
              </li>
            ))}
          </ul>
          {data.countingFrom !== null ? (
            <p data-slot="counting-from" className="text-sm">
              {countingFromText(data.countingFrom)}
            </p>
          ) : null}
          <div data-slot="strip-text" className="text-sm">
            <p>{text.summary}</p>
            {text.notAnswered.length > 0 ? (
              <details>
                <summary className="cursor-pointer underline">
                  Half-hours that were not answered ({text.notAnswered.length})
                </summary>
                <ul className="mt-2 space-y-0.5">
                  {text.notAnswered.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card data-slot="call-rows">
        <CardHeader>
          <CardTitle>
            <h2>Calls</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm" aria-label="Calls by type">
            <thead>
              <tr>
                {["Call", "Newest outcome", "Last call", "Calls in 24 hours", "Failures"].map(
                  (h) => (
                    <th key={h} scope="col" className="px-3 py-2 text-left font-medium">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.op} data-slot="call-row" data-op={r.op}>
                  <th scope="row" className="px-3 py-2 text-left font-normal">
                    {OP_LABEL[r.op] ?? r.op}
                  </th>
                  <td className="px-3 py-2">
                    <StatusBadge family="Engine" state={outcomeState(r.newest?.outcome ?? null)} />
                  </td>
                  <td className="px-3 py-2">
                    {r.newest ? formatAgo(r.newest.at, now) : "no call recorded"}
                  </td>
                  <td className="mono px-3 py-2">{r.calls}</td>
                  <td className="mono px-3 py-2">{r.failures}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card data-slot="engine-metrics">
        <CardHeader>
          <CardTitle>
            <h2>Engine metrics</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm">{NO_METRICS_TEXT}</p>
        </CardContent>
      </Card>
    </div>
  );
}
