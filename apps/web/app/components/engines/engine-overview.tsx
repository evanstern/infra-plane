// The engine page's Overview (spec 082 D11, SPEC 7.4), in SPEC order and only the sections built so
// far: Try a search (spec 083), the Engine facts, At a glance and What this engine reports. A section that needs a capability the adapter does not report is not drawn.
import type { EngineDetail } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import {
  engineAddress,
  lastKnownText,
  latencyText,
  outcomeText,
  retrievalGlanceText,
  versionsText,
} from "~/lib/engines";
import { ENTITY_TABS } from "~/lib/entity-tabs";
import { AdapterTag, PersonalTag } from "./adapter-tag";
import { TryASearch } from "./try-a-search";
import { UnreachableBanner } from "./unreachable-banner";

const CAPABILITY_LABELS: Record<string, string> = {
  search: "Search",
  fetch: "Fetch",
  versions: "Versions",
};

/**
 * One line per tab beyond the Overview (SPEC 7.4): what that tab holds right now. A card that adds
 * a tab adds its line here; until then a tab with no line is not listed.
 */
const TAB_LINES: Readonly<Record<string, (detail: EngineDetail) => string>> = {
  retrieval: (detail) => retrievalGlanceText(detail.engine.citations),
};

export function lastSearchText(detail: EngineDetail): string {
  const last = detail.engine.lastSearch;
  if (last === null) return "no search yet";
  return `${outcomeText(last)}, ${formatTime(last.at)} (${latencyText(last)})`;
}

export function latencySummary(detail: EngineDetail): string {
  const { medianMs, p95Ms, searches } = detail.latency;
  if (medianMs === null || p95Ms === null) return "no answered search in 7 days";
  return `median ${medianMs} ms, p95 ${p95Ms} ms (${searches} ${searches === 1 ? "search" : "searches"}, 7 days)`;
}

export function EngineOverview({ detail }: { detail: EngineDetail }) {
  const { engine } = detail;
  const facts: [string, React.ReactNode][] = [
    ["Adapter", <AdapterTag key="a" adapter={engine.adapter} />],
    [
      "Holds",
      <span key="h">
        {engine.kind === "document" ? "Documents" : "Live state"}
        {engine.personal ? (
          <>
            {" "}
            <PersonalTag />
            <span className="ml-2 text-muted-foreground">
              A label only: every question searches it.
            </span>
          </>
        ) : null}
      </span>,
    ],
    ["Versions", `Reports versions: ${versionsText(engine.versions)}`],
    ["Last search", lastSearchText(detail)],
    ["Latency", latencySummary(detail)],
    ["Runs on", detail.runsOn ?? "Outside the estate. infra-plane sees only its endpoint."],
  ];
  const unreachable = engine.state === "unreachable";
  const otherTabs = ENTITY_TABS.engine.filter((t) => t.id !== "overview");
  return (
    <div className="space-y-6">
      <UnreachableBanner detail={detail} />
      <TryASearch detail={detail} />

      <Card data-slot="engine-facts">
        <CardHeader>
          <CardTitle>
            <h2>Engine</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid max-w-2xl grid-cols-[8rem_1fr] gap-y-2 text-sm">
            {facts.map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="text-muted-foreground">{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card data-slot="engine-glance">
        <CardHeader>
          <CardTitle>
            <h2>At a glance</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {otherTabs.flatMap((t) => {
              const line = TAB_LINES[t.id];
              return line
                ? [
                    <li key={t.id}>
                      <Link to={`${engineAddress(engine.name)}/${t.path}`} className="underline">
                        {t.label}
                      </Link>
                      {`: ${line(detail)}`}
                    </li>,
                  ]
                : [];
            })}
            <li>This engine does not report its corpus.</li>
          </ul>
        </CardContent>
      </Card>

      <Card data-slot="engine-capabilities">
        <CardHeader>
          <CardTitle>
            <h2>What this engine reports</h2>
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Read from the {engine.adapter} adapter's capabilities().
          </p>
        </CardHeader>
        <CardContent>
          <Table aria-label="What this engine reports">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Capability</TableHead>
                <TableHead scope="col">Reports</TableHead>
                <TableHead scope="col">What it means here</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detail.capabilities.map((c) => (
                <TableRow key={c.id} data-slot="capability-row" data-capability={c.id}>
                  <TableHead scope="row" className="font-normal">
                    {CAPABILITY_LABELS[c.id] ?? c.id}
                  </TableHead>
                  <TableCell>
                    {unreachable ? (
                      <>
                        <StatusBadge family="Capability" state="unknown" />
                        <span data-slot="last-known" className="ml-2 text-muted-foreground">
                          {lastKnownText(c.state)}
                        </span>
                      </>
                    ) : (
                      <StatusBadge family="Capability" state={c.state} />
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal text-sm">{c.sentence}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
