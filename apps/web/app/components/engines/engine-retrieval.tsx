// The engine page's Retrieval tab (spec 084, SPEC 7.4): whether the engine earns its place, counted
// from infra-plane's own answer and call records. Titles, versions, counts and the operator's own
// questions only: never document content. Tables are rows from 700 px and stacked rows with a label
// before each value below it, as on the Overview's hit table.
import type { EngineRetrieval, RetrievalCheck } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatTime } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { checkText, MISS_REASON_TEXT, retrievalMetaText, sharePercent } from "~/lib/engines";

const CELL =
  "block px-3 py-1 before:mr-2 before:text-muted-foreground before:content-[attr(data-label)] nav:table-cell nav:py-2 nav:before:content-none";
const HEAD = "hidden px-3 py-2 text-left font-medium text-muted-foreground nav:table-cell";

const askHref = (conversationId: string): string => `/ask/${encodeURIComponent(conversationId)}`;

function Check({ check }: { check: RetrievalCheck | null }) {
  if (check === "stale") return <StatusBadge family="Citation" state="stale" />;
  if (check === "gone") return <StatusBadge family="Citation" state="not-verified" detail="gone" />;
  return <span>{checkText(check)}</span>;
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div data-slot="stat" className="min-w-0 bg-bg-panel px-2.5 py-2">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="m-0 text-xl leading-tight font-semibold text-fg tabular-nums">
        <span className="mono">{value}</span>
      </dd>
      {note ? <p className="m-0 text-sm text-fg-muted">{note}</p> : null}
    </div>
  );
}

function StatRow({ data }: { data: EngineRetrieval }) {
  const s = data.stats;
  const share = sharePercent(s.answersCiting, s.answers);
  const lat = s.latency;
  return (
    <dl
      data-slot="retrieval-stats"
      className="m-0 grid grid-cols-2 gap-px bg-border md:grid-cols-3 xl:grid-cols-6"
    >
      <Stat
        label="Answers that cite it"
        value={share === null ? "-" : `${share}%`}
        note={`${s.answersCiting} of ${s.answers} answers`}
      />
      <Stat label="Citations" value={String(s.citations)} />
      <Stat label="Stale" value={String(s.stale)} />
      <Stat label="Gone" value={String(s.gone)} />
      <Stat label="Timeouts" value={String(s.timeouts)} note="answers it was not in time for" />
      <Stat
        label="Latency"
        value={lat.medianMs === null ? "-" : `${lat.medianMs} ms`}
        note={
          lat.p95Ms === null
            ? "no answered search in 7 days"
            : `median, p95 ${lat.p95Ms} ms (${lat.searches} searches)`
        }
      />
    </dl>
  );
}

function PerDayChart({ data }: { data: EngineRetrieval }) {
  const max = Math.max(1, ...data.perDay.map((d) => d.citations));
  const total = data.perDay.reduce((n, d) => n + d.citations, 0);
  return (
    <div className="space-y-3">
      <div
        data-slot="per-day-chart"
        role="img"
        aria-label={`Citations per day over 14 days, ${total} in all`}
        className="flex h-24 items-end gap-1"
      >
        {data.perDay.map((d) => (
          <div
            key={d.day}
            data-slot="per-day-bar"
            data-day={d.day}
            data-citations={d.citations}
            title={`${d.day}: ${d.citations}`}
            className="min-h-px flex-1 bg-chart-1"
            style={{ height: `${Math.round((100 * d.citations) / max)}%` }}
          />
        ))}
      </div>
      <details data-slot="per-day-table">
        <summary className="cursor-pointer text-sm underline">Show as a table</summary>
        <table className="mt-2 text-sm" aria-label="Citations per day">
          <thead>
            <tr>
              <th scope="col" className="pr-6 text-left font-medium">
                Day
              </th>
              <th scope="col" className="text-left font-medium">
                Citations
              </th>
            </tr>
          </thead>
          <tbody>
            {data.perDay.map((d) => (
              <tr key={d.day}>
                <td className="pr-6">{d.day}</td>
                <td className="mono">{d.citations}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function MostCited({ data }: { data: EngineRetrieval }) {
  if (data.mostCited.length === 0) {
    return <p className="text-sm text-muted-foreground">No answer cited this engine in 7 days.</p>;
  }
  return (
    <table className="w-full text-sm" aria-label="Most cited from this engine">
      <thead>
        <tr>
          <th scope="col" className={HEAD}>
            Document
          </th>
          <th scope="col" className={HEAD}>
            Version
          </th>
          <th scope="col" className={HEAD}>
            Citations
          </th>
          <th scope="col" className={HEAD}>
            Newest check
          </th>
          <th scope="col" className={HEAD}>
            Newest answer
          </th>
        </tr>
      </thead>
      <tbody className="block nav:table-row-group">
        {data.mostCited.map((d) => (
          <tr
            key={d.itemId}
            data-slot="most-cited-row"
            className="block border-t py-1 nav:table-row"
          >
            <td data-label="Document" className={CELL}>
              {d.title}
            </td>
            <td data-label="Version" className={`${CELL} mono`}>
              {d.version}
            </td>
            <td data-label="Citations" className={`${CELL} mono`}>
              {d.citations}
            </td>
            <td data-label="Newest check" className={CELL}>
              <Check check={d.check} />
            </td>
            <td data-label="Newest answer" className={CELL}>
              <Link to={askHref(d.conversationId)} className="underline">
                Open the answer
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Evaluation({ data }: { data: EngineRetrieval }) {
  const e = data.evaluation;
  if (e === null) {
    return (
      <p className="text-sm text-muted-foreground">
        No golden case expects this engine. Add a <span className="mono">mustCite</span> entry{" "}
        <span className="mono">{`${data.engine}:<item>`}</span> to a case in a set named in{" "}
        <span className="mono">IP_EVAL_SETS</span> (see the eval docs in docs/deploy.md).{" "}
        <Link to="/settings" className="underline">
          Answer quality
        </Link>
      </p>
    );
  }
  const precision =
    e.citationPrecision === null ? "no data" : `${(e.citationPrecision * 100).toFixed(1)}%`;
  return (
    <div className="space-y-2 text-sm">
      <dl data-slot="retrieval-eval" className="grid max-w-md grid-cols-[10rem_1fr] gap-y-1">
        <dt className="text-muted-foreground">Cases that expect it</dt>
        <dd>{e.expectedCases}</dd>
        <dt className="text-muted-foreground">Passed</dt>
        <dd>{e.lastRunAt === null ? "not run yet" : `${e.passed} of ${e.cases}`}</dd>
        <dt className="text-muted-foreground">Citation precision</dt>
        <dd>{e.lastRunAt === null ? "not run yet" : precision}</dd>
        <dt className="text-muted-foreground">Last run</dt>
        <dd>{e.lastRunAt === null ? "never" : formatTime(e.lastRunAt)}</dd>
      </dl>
      <p>
        Sets: {e.sets.join(", ")}.{" "}
        <Link to="/settings" className="underline">
          Answer quality
        </Link>
      </p>
    </div>
  );
}

function DidNotHelp({ data }: { data: EngineRetrieval }) {
  if (data.didNotHelp.length === 0) {
    return <p className="text-sm text-muted-foreground">No answer in 7 days went without it.</p>;
  }
  return (
    <table className="w-full text-sm" aria-label="Where it did not help">
      <thead>
        <tr>
          <th scope="col" className={HEAD}>
            Question
          </th>
          <th scope="col" className={HEAD}>
            Asked
          </th>
          <th scope="col" className={HEAD}>
            Why
          </th>
          <th scope="col" className={HEAD}>
            Answer
          </th>
        </tr>
      </thead>
      <tbody className="block nav:table-row-group">
        {data.didNotHelp.map((m) => (
          <tr key={m.answerId} data-slot="miss-row" className="block border-t py-1 nav:table-row">
            <td data-label="Question" className={CELL}>
              {m.question}
            </td>
            <td data-label="Asked" className={CELL}>
              {formatTime(m.at)}
            </td>
            <td data-label="Why" className={CELL}>
              {MISS_REASON_TEXT[m.reason] ?? m.reason}
            </td>
            <td data-label="Answer" className={CELL}>
              <Link to={askHref(m.conversationId)} className="underline">
                Open the answer
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function EngineRetrievalView({ data }: { data: EngineRetrieval }) {
  return (
    <div data-slot="engine-retrieval" className="space-y-6">
      <p className="text-sm text-muted-foreground">
        {retrievalMetaText(data.timeZone, data.countingFrom)}
      </p>
      <StatRow data={data} />
      <Section title="Citations over time">
        <PerDayChart data={data} />
      </Section>
      <Section title="Most cited from this engine">
        <MostCited data={data} />
      </Section>
      <Section title="Evaluation">
        <Evaluation data={data} />
      </Section>
      <Section title="Where it did not help">
        <DidNotHelp data={data} />
      </Section>
    </div>
  );
}
