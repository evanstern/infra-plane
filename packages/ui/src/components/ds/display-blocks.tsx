import {
  type DisplayPart,
  type EntityPayload,
  entityPayloadSchema,
  type LogPayload,
  logPayloadSchema,
  type Scalar,
  type StepsPayload,
  stepsPayloadSchema,
  type TableColumn,
  type TablePayload,
  tablePayloadSchema,
} from "@infra-plane/contracts";
import type { ReactNode } from "react";
import { formatTime, useTimeFormat } from "../../lib/format";
import { findState } from "../../lib/states";
import { cn } from "../../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { type BlockCap, BlockFrame } from "./block-frame";
import type { CitationChipProps } from "./citation-chip";
import { LogStream } from "./log-stream";
import { StatusBadge } from "./status-badge";
import { ToolRow } from "./tool-steps";

/** Families a state value can belong to, in the order they are tried. A value no family names is
 * shown as plain text in a neutral outline: never a guessed state. */
const PILL_FAMILIES = [
  "VM",
  "Plan",
  "Outcome",
  "Node",
  "VM lock",
  "Verification",
  "Restore proof",
  "Backup flag",
  "Step",
] as const;

const familyOf = (state: string): string | undefined =>
  PILL_FAMILIES.find((f) => findState(f, state) !== undefined);

/** A state value as a pill from the state table, or as outlined text when the table lacks it. */
export function StatePill({ state }: { state: string }) {
  const family = familyOf(state);
  if (!family) {
    return (
      <span
        data-slot="state-text"
        className="inline-flex h-5 items-center rounded-full border border-dashed border-border-strong px-2 text-sm leading-none whitespace-nowrap text-fg-muted"
      >
        {state}
      </span>
    );
  }
  return <StatusBadge family={family} state={state} />;
}

const text = (v: Scalar): string => (v === null ? "" : String(v));

/** The server stores a row under its column keys, dotted keys included. */
const cellOf = (row: Record<string, Scalar>, key: string): Scalar => row[key] ?? null;

function Cell({ column, value }: { column: TableColumn; value: Scalar }) {
  const timeFormat = useTimeFormat();
  if (value === null || value === "") return <span className="text-fg-muted">{"—"}</span>;
  switch (column.type) {
    case "number":
      return <span className="mono tabular-nums">{text(value)}</span>;
    case "state":
      return <StatePill state={text(value)} />;
    case "time":
      return (
        <span className="mono">
          {typeof value === "string" ? formatTime(value, timeFormat) : text(value)}
        </span>
      );
    default:
      return <span>{text(value)}</span>;
  }
}

/** Typed columns: numbers right-aligned in mono, states as pills, times in the page's format. The
 * table scrolls sideways inside the block at narrow widths. */
export function TableBlock({ payload }: { payload: TablePayload }) {
  return (
    <Table data-slot="table-block">
      <TableHeader>
        <TableRow className="bg-bg-sunken hover:bg-bg-sunken">
          {payload.columns.map((c) => (
            <TableHead
              key={c.key}
              scope="col"
              className={cn(
                "h-8 px-2.5 text-sm text-fg-muted",
                c.type === "number" && "text-right",
              )}
            >
              {c.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {payload.rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={Math.max(payload.columns.length, 1)} className="text-fg-muted">
              No rows.
            </TableCell>
          </TableRow>
        ) : (
          payload.rows.map((row, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity of their own
            <TableRow key={i} className="hover:bg-bg-hover">
              {payload.columns.map((c) => (
                <TableCell
                  key={c.key}
                  className={cn("px-2.5 py-1.5", c.type === "number" && "text-right")}
                >
                  <Cell column={c} value={cellOf(row, c.key)} />
                </TableCell>
              ))}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

/** One entity: name, where it lives, its state pills, and the facts that matter as a list. */
export function EntityBlock({ payload }: { payload: EntityPayload }) {
  return (
    <div data-slot="entity-block" className="grid gap-2 px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="mono font-semibold [overflow-wrap:anywhere]">{payload.name}</span>
        <span className="text-sm text-fg-muted">
          {payload.kind}
          {payload.placement ? ` · ${payload.placement}` : ""}
        </span>
      </div>
      {payload.pills.length > 0 ? (
        <div data-slot="entity-pills" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {payload.pills.map((p) => (
            <span
              key={`${p.label}:${p.state}`}
              className="inline-flex items-center gap-1.5 text-sm"
            >
              <span className="text-fg-muted">{p.label}</span>
              <StatePill state={p.state} />
            </span>
          ))}
        </div>
      ) : null}
      {payload.facts.length > 0 ? (
        // grid-cols-[max-content_1fr]: no grid-template token exists; plan-card.tsx uses the same.
        <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          {payload.facts.map((f) => (
            <div key={f.label} className="contents">
              <dt className="text-fg-muted">{f.label}</dt>
              <dd className="mono m-0 [overflow-wrap:anywhere]">
                {f.value === null || f.value === "" ? "—" : text(f.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

/** The built log well, inside the frame: the frame's border, not a second one. */
export function LogBlock({ payload, title }: { payload: LogPayload; title: string }) {
  return (
    <LogStream
      title={title}
      maxHeight={240}
      timeColumnPx={176}
      className="rounded-none border-0"
      lines={payload.lines.map((l) => ({ text: l.text, ...(l.at ? { at: l.at } : {}) }))}
      emptyText="No lines."
    />
  );
}

/** The turn's tool calls as rows in a sunken well; a row opens its raw result when it has one. */
export function StepsBlock({ payload }: { payload: StepsPayload }) {
  return (
    <ol data-slot="steps-block" className="m-0 list-none divide-y divide-border bg-bg-sunken p-0">
      {payload.steps.map((s, i) => (
        <li key={s.callId}>
          <ToolRow n={i + 1} step={s} />
        </li>
      ))}
    </ol>
  );
}

/** The text of a block, set as text and never as markup. Unknown kinds and payloads that fail
 * their schema read this way, so a newer server never breaks an older page. */
export function TextFallback({ text: body }: { text: string }) {
  return (
    <pre
      data-slot="display-fallback"
      className="mono m-0 overflow-x-auto px-2.5 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]"
    >
      {body}
    </pre>
  );
}

interface Entry {
  render: (payload: unknown, part: DisplayPart) => ReactNode | null;
  capUnit: string;
}

const parsed = <T,>(
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } },
  payload: unknown,
): T | null => {
  const r = schema.safeParse(payload);
  return r.success ? r.data : null;
};

/** Kind to renderer. A renderer returns null for a payload it cannot read; the block then shows
 * its text fallback. */
export const displayRegistry: Readonly<Record<string, Entry>> = {
  table: {
    capUnit: "rows",
    render: (payload) => {
      const p = parsed(tablePayloadSchema, payload);
      return p ? <TableBlock payload={p} /> : null;
    },
  },
  entity: {
    capUnit: "",
    render: (payload) => {
      const p = parsed(entityPayloadSchema, payload);
      return p ? <EntityBlock payload={p} /> : null;
    },
  },
  log: {
    capUnit: "lines",
    render: (payload, part) => {
      const p = parsed(logPayloadSchema, payload);
      return p ? <LogBlock payload={p} title={part.caption} /> : null;
    },
  },
  steps: {
    capUnit: "calls",
    render: (payload) => {
      const p = parsed(stepsPayloadSchema, payload);
      return p ? <StepsBlock payload={p} /> : null;
    },
  },
};

/** The citation chip a block carries: the handle of the stored tool result it was built from. */
const sourceOf = (part: DisplayPart): CitationChipProps => ({
  // A plan block may have no handle (phase 2 renders it as a plan block).
  handle: part.handle ?? "",
  // The payload is copied from the stored result by the server, so the chip reads as supported.
  state: "supported",
  snippet: part.fallbackText.slice(0, 240),
  source: "tool result",
  version: part.asOf,
  kind: "live",
  updatedAt: part.asOf,
});

/**
 * One display block (spec 039): the frame around the renderer its kind names, or around the
 * text fallback when the kind is unknown or the payload does not fit it.
 */
export function DisplayBlock({ part, className }: { part: DisplayPart; className?: string }) {
  const entry = Object.hasOwn(displayRegistry, part.kind) ? displayRegistry[part.kind] : undefined;
  const body = entry ? entry.render(part.payload, part) : null;
  const cap: BlockCap | null = part.cap;
  return (
    <BlockFrame
      kind={part.kind}
      caption={part.caption}
      cap={cap}
      capUnit={entry?.capUnit || "rows"}
      href={part.openFullSize}
      source={sourceOf(part)}
      className={className}
    >
      {body ?? <TextFallback text={part.fallbackText} />}
    </BlockFrame>
  );
}
