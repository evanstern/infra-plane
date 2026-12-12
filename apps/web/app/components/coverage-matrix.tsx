import type {
  Coverage,
  CoverageCell as CoverageCellView,
  CoverageRow,
} from "@infra-plane/contracts";
import { CoverageCell, coverageCellText } from "@infra-plane/ui/components/ds/coverage-cell";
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
import { COLUMN_LABELS, columnHeadingHref, gapCells, serviceAddress } from "~/lib/services";

const rowName = (row: CoverageRow): string => row.displayName ?? row.service;

/** A cell's pill family in the state table's words (the wire names are lower case and hyphenated). */
const FAMILY_NAMES: Readonly<Record<string, string>> = {
  coverage: "Coverage",
  check: "Check",
  "backup-flag": "Backup flag",
  verification: "Verification",
  "restore-proof": "Restore proof",
  expiry: "Expiry",
};

function MatrixCell({ cell }: { cell: CoverageCellView }) {
  const column = COLUMN_LABELS[cell.column];
  if (cell.family === "count") {
    // A count is text in the muted ink, not a pill (additions 4.4); it links to the Inbox.
    const text = `${column}: ${cell.label}`;
    return (
      <Link
        to={cell.href}
        aria-label={text}
        title={text}
        className="mx-auto flex h-7 min-w-7 items-center justify-center rounded-md px-1 text-sm text-fg-muted tabular-nums underline-offset-2 outline-none hover:bg-bg-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {cell.state}
      </Link>
    );
  }
  return (
    <CoverageCell
      column={column}
      family={cell.family}
      state={cell.state}
      label={cell.label}
      href={cell.href}
      reason={cell.reason}
    />
  );
}

/**
 * The coverage matrix (SPEC 5.7, additions 4.5): every service against the columns the configured
 * sources can speak to. From 700 px up it is a table of icon-only cells; below, the gaps list: each
 * service with only its gaps as labelled pills, or "covered". Both are in the page; the nav
 * breakpoint shows one.
 */
export function CoverageMatrix({ coverage }: { coverage: Coverage }) {
  const { columns, rows, sources } = coverage;
  return (
    <div className="space-y-3">
      <div data-view="matrix" className="hidden nav:block">
        <Table aria-label="Service coverage">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Service</TableHead>
              {columns.map((column) => {
                const href = columnHeadingHref(column);
                return (
                  <TableHead key={column} scope="col" className="text-center">
                    {href ? (
                      <Link to={href} className="underline-offset-2 hover:underline">
                        {COLUMN_LABELS[column]}
                      </Link>
                    ) : (
                      COLUMN_LABELS[column]
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.service}>
                <TableHead scope="row" className="font-normal">
                  <Link
                    to={serviceAddress(row.service)}
                    className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
                  >
                    {rowName(row)}
                  </Link>
                </TableHead>
                {columns.map((column) => {
                  const cell = row.cells.find((c) => c.column === column);
                  return (
                    <TableCell key={column} className="text-center">
                      {cell ? <MatrixCell cell={cell} /> : null}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div data-view="gaps" className="nav:hidden">
        <ul aria-label="Coverage gaps" className="divide-y rounded-md border">
          {rows.map((row) => {
            const gaps = gapCells(row);
            return (
              <li key={row.service} className="space-y-1.5 p-3">
                <Link
                  to={serviceAddress(row.service)}
                  className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
                >
                  {rowName(row)}
                </Link>
                <div className="flex flex-wrap gap-2">
                  {gaps.length === 0 ? (
                    <StatusBadge family="Coverage" state="covered" />
                  ) : (
                    gaps.map((cell) => (
                      <Link
                        key={cell.column}
                        to={cell.href}
                        title={coverageCellText(
                          COLUMN_LABELS[cell.column],
                          cell.label,
                          cell.reason,
                        )}
                        className="inline-flex"
                      >
                        <StatusBadge
                          family={FAMILY_NAMES[cell.family] ?? cell.family}
                          state={cell.state}
                          detail={COLUMN_LABELS[cell.column]}
                        />
                      </Link>
                    ))
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="text-xs text-fg-muted">
        Read from {sources.map((s) => `${s.name}${s.reachable ? "" : " (unreachable)"}`).join(", ")}
        .
      </p>
    </div>
  );
}
