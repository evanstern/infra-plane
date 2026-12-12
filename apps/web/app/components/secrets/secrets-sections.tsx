// The pieces the Secrets page and the Secrets tabs share (spec 057): the sources line and the table
// of secrets. State is a Secret family pill. Names, folders, ages and rules only; no value exists
// in the data this renders.
import type { SecretRow, SecretSourceStatus } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import {
  ageText,
  displayName,
  findingSentence,
  referencedStacks,
  ruleText,
  secretStackAddress,
} from "~/lib/secrets";

export function SourcesLine({
  sources,
  nowMs,
}: {
  sources: readonly SecretSourceStatus[];
  nowMs: number;
}) {
  if (sources.length === 0) return null;
  return (
    <ul aria-label="Sources" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {sources.map((s) => (
        <li key={s.id} className="inline-flex flex-wrap items-center gap-1">
          <span className="mono">{s.id}</span> ({s.kind}){" "}
          <StatusBadge family="Node" state={s.reachable ? "online" : "offline"} />
          <span className="text-muted-foreground">
            {nowMs > 0 && s.readAt ? `read ${formatAgo(s.readAt, nowMs)}` : ""}
          </span>
          {s.error ? <span className="basis-full text-destructive">{s.error}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** The table of secrets, in the order served (worst first). `showStacks` adds the Used by column. */
export function SecretsTable({
  rows,
  label,
  showStacks = true,
}: {
  rows: readonly SecretRow[];
  label: string;
  showStacks?: boolean;
}) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>Secret</TableHead>
          <TableHead>State</TableHead>
          {showStacks ? <TableHead>Used by</TableHead> : null}
          <TableHead>Manager entry</TableHead>
          <TableHead>Age</TableHead>
          <TableHead>Rule</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            <TableCell>
              <div className="space-y-1">
                <span className="mono font-medium" title={r.name}>
                  {displayName(r.name)}
                </span>
                {r.findings.length > 0 ? (
                  <ul aria-label={`Findings for ${r.name}`} className="text-xs text-destructive">
                    {r.findings.map((f) => (
                      <li key={f}>{findingSentence(f)}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </TableCell>
            <TableCell>
              <StatusBadge family="Secret" state={r.state} />
            </TableCell>
            {showStacks ? (
              <TableCell>
                <div className="flex flex-col gap-1">
                  {referencedStacks(r).map((s) => (
                    <Link
                      key={`${s.host}/${s.stack}`}
                      to={secretStackAddress(s.host, s.stack)}
                      className="underline-offset-2 hover:underline"
                    >
                      {s.stack} <span className="mono text-muted-foreground">{s.host}</span>
                    </Link>
                  ))}
                </div>
              </TableCell>
            ) : null}
            <TableCell className="mono">
              {r.entry ? `${r.entry.folder ? `${r.entry.folder}/` : ""}${r.entry.name}` : "-"}
            </TableCell>
            <TableCell>{ageText(r.ageDays)}</TableCell>
            <TableCell>
              {ruleText(r)}
              {r.rule?.runbook && /^https?:\/\//.test(r.rule.runbook) ? (
                <>
                  {" "}
                  <a
                    href={r.rule.runbook}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline"
                  >
                    Runbook
                  </a>
                </>
              ) : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
