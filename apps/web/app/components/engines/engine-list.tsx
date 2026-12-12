// The context engine list (spec 082, SPEC 7.4): a table of every engine from 700 px up, stacked
// rows with a label before each cell below it (additions proposal 5a.5). Both are in the page;
// the `nav` breakpoint shows one. No URL, token or header is in the data, so none is shown.
import type { EngineSummary } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { Link } from "react-router";
import {
  citationsText,
  engineAddress,
  latencyText,
  needsYouText,
  versionsText,
} from "~/lib/engines";
import { AdapterTag, PersonalTag } from "./adapter-tag";

function EngineName({ engine }: { engine: EngineSummary }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Link
        to={engineAddress(engine.name)}
        className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
      >
        {engine.name}
      </Link>
      {engine.personal ? <PersonalTag /> : null}
    </span>
  );
}

export function EngineList({ engines }: { engines: readonly EngineSummary[] }) {
  return (
    <div className="space-y-3">
      <div data-view="table" className="hidden nav:block">
        <Table aria-label="Context engines">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Engine</TableHead>
              <TableHead scope="col">Adapter</TableHead>
              <TableHead scope="col">State</TableHead>
              <TableHead scope="col">Last search latency</TableHead>
              <TableHead scope="col">Versions</TableHead>
              <TableHead scope="col">Citations, 7 days</TableHead>
              <TableHead scope="col">Needs you</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {engines.map((e) => (
              <TableRow key={e.name} data-slot="engine-row" data-engine={e.name}>
                <TableCell>
                  <EngineName engine={e} />
                </TableCell>
                <TableCell>
                  <AdapterTag adapter={e.adapter} />
                </TableCell>
                <TableCell>
                  <StatusBadge family="Engine" state={e.state} />
                </TableCell>
                <TableCell>{latencyText(e.lastSearch)}</TableCell>
                <TableCell>{versionsText(e.versions)}</TableCell>
                <TableCell>{citationsText(e.citations)}</TableCell>
                <TableCell>{needsYouText(e.needsYou)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul data-view="stack" aria-label="Context engines" className="space-y-3 nav:hidden">
        {engines.map((e) => (
          <li
            key={e.name}
            data-slot="engine-card"
            data-engine={e.name}
            className="space-y-2 rounded-lg border p-3 text-sm"
          >
            <p>
              <EngineName engine={e} />
            </p>
            <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5">
              <Row label="Adapter">
                <AdapterTag adapter={e.adapter} />
              </Row>
              <Row label="State">
                <StatusBadge family="Engine" state={e.state} />
              </Row>
              <Row label="Last search latency">{latencyText(e.lastSearch)}</Row>
              <Row label="Versions">{versionsText(e.versions)}</Row>
              <Row label="Citations, 7 days">{citationsText(e.citations)}</Row>
              <Row label="Needs you">{needsYouText(e.needsYou)}</Row>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
