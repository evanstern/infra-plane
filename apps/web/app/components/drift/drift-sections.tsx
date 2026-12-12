// The pieces the Drift report, the stack's Changes tab and the Inbox evidence share (spec 056): the
// per-unit declared / on host / running table and the finding list. State is a Drift family pill
// on the report; here images are text, shown side by side.
import type { DriftFinding, StackDrift } from "@infra-plane/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { driftSentence } from "~/lib/drift";

const image = (ref: string | null) => (ref === null ? "-" : ref);

/** Per unit: the declared image, the on-host image (only when a source reads it) and the running one. */
export function UnitsTable({
  units,
  onHost,
  label,
}: {
  units: StackDrift["units"];
  onHost: boolean;
  label: string;
}) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>Unit</TableHead>
          <TableHead>Declared</TableHead>
          {onHost ? <TableHead>On host</TableHead> : null}
          <TableHead>Running</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {units.map((u) => {
          const differs = u.declared !== null && u.running !== null && u.declared !== u.running;
          return (
            <TableRow key={u.unit}>
              <TableCell className="mono font-medium">{u.unit}</TableCell>
              <TableCell className="mono">{image(u.declared)}</TableCell>
              {onHost ? <TableCell className="mono">{image(u.onHost)}</TableCell> : null}
              <TableCell className={`mono${differs ? " font-semibold" : ""}`}>
                {image(u.running)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** One line per finding: the kind, the sentence, and the source that said it. */
export function FindingList({
  findings,
  label,
}: {
  findings: readonly DriftFinding[];
  label: string;
}) {
  return (
    <ul aria-label={label} className="divide-y rounded-md border">
      {findings.map((f) => (
        <li
          key={[f.kind, f.unit, f.declared, f.actual, f.sourceId].join("|")}
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm"
        >
          <span className="mono text-muted-foreground">{f.kind}</span>
          <span>{driftSentence(f)}</span>
          {f.sourceId ? <span className="mono ml-auto">{f.sourceId}</span> : null}
        </li>
      ))}
    </ul>
  );
}
