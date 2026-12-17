import type { AlertSeverity } from "@infra-plane/contracts";
import { StaleMarker } from "@infra-plane/ui/components/ds/stale-marker";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button, buttonVariants } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { Link } from "react-router";
import { useAssistant } from "~/components/assistant/assistant-provider";
import { DeclareIncidentDialog } from "~/components/incidents/declare-dialog";
import { canInvestigate } from "~/lib/agents";
import type { InboxItemResponse } from "~/lib/api";
import { sinceText } from "~/lib/inbox";
import { canDeclareFrom, defaultSeverity, isDeclareSuggestion } from "~/lib/incidents";
import { useTimeZone } from "~/lib/use-time-zone";
import { type Disposition, DispositionForm } from "./disposition-form";
import { evidenceBodyFor } from "./evidence-bodies";
import { InvestigateAction } from "./investigate-action";
import { isPlanItemKind } from "./plan-item-body";
import "./register-bodies";

/**
 * The evidence view of one item (SPEC 6.4), top to bottom: title, pill, entity link and since; the
 * next action as the primary button and at most one secondary; evidence rows with their source and
 * age (a fact past its limit carries the stale marker); the kind's own body, if it registered one;
 * the note; the rank reason; links to the entity and the report; Snooze, Dismiss, Ask about this.
 * The view never approves a plan: "Review and approve" is a link to the plan page.
 */
export function EvidenceView({
  item,
  disposition,
  nowMs,
  hasInvestigator = false,
  onDispose,
  onUndo,
  onDeclare,
  declareOnArrival = false,
}: {
  item: InboxItemResponse["item"];
  disposition: InboxItemResponse["disposition"];
  nowMs: number;
  /** An active runtime with the investigator role exists (spec 053 R2). */
  hasInvestigator?: boolean;
  /** Resolves when the write is done; a rejection's message shows in the form. */
  onDispose: (disposition: Disposition) => Promise<void>;
  onUndo: () => Promise<void>;
  /** Declares an incident from this item (spec 066 D2); resolves once it is declared. */
  onDeclare?: (input: { title: string; severity: AlertSeverity }) => Promise<void>;
  /** The page arrived through the suggestion's link (`?declare=incident`): the dialog opens. */
  declareOnArrival?: boolean;
}) {
  const assistant = useAssistant();
  const timeZone = useTimeZone();
  const [mode, setMode] = useState<"snooze" | "dismiss" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declaring, setDeclaring] = useState(declareOnArrival);
  const canDeclare = onDeclare !== undefined && canDeclareFrom(item.kind) && !disposition;
  const Body = evidenceBodyFor(item.kind);
  // A plan item's pane is the plan block: it stands where the single link used to (spec 149).
  const planBlock = isPlanItemKind(item.kind) && Body !== null;

  async function run(work: () => Promise<void>, closeForm: boolean) {
    setBusy(true);
    setError(null);
    try {
      await work();
      if (closeForm) setMode(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article aria-label={item.title} className="grid max-w-[1000px] gap-4 pb-10">
      <header className="grid gap-2">
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{item.title}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <StatusBadge family={item.pill.family} state={item.pill.state} />
          <Link
            to={item.entity.href}
            className="mono text-fg-accent underline-offset-2 hover:underline"
          >
            {item.entity.name}
          </Link>
          <span className="text-fg-muted">{sinceText(item, nowMs)}</span>
          {item.deadline ? (
            <span className="text-fg-muted">until {formatTime(item.deadline)}</span>
          ) : null}
        </div>
      </header>

      {disposition ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-md border bg-bg-sunken p-3 text-sm"
        >
          <p>
            {disposition.kind === "snooze"
              ? `Snoozed until ${formatTime(disposition.until)}. Reason: ${disposition.reason}`
              : `Dismissed. Reason: ${disposition.reason}. It returns if the facts it rests on change.`}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void run(onUndo, false)}
          >
            Undo
          </Button>
        </div>
      ) : null}
      {disposition && error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {planBlock && Body ? <Body item={item} /> : null}

      {planBlock ? null : (
        <div className="flex flex-wrap gap-2">
          <Link to={item.action.href} className={buttonVariants({ variant: "default" })}>
            {item.action.label}
          </Link>
          {item.secondary && isDeclareSuggestion(item.secondary) && canDeclare ? (
            <Button type="button" variant="outline" onClick={() => setDeclaring(true)}>
              {item.secondary.label}
            </Button>
          ) : item.secondary ? (
            <Link to={item.secondary.href} className={buttonVariants({ variant: "outline" })}>
              {item.secondary.label}
            </Link>
          ) : null}
        </div>
      )}

      {canInvestigate(item.kind) ? (
        <InvestigateAction subject={item.id} hasRuntime={hasInvestigator} />
      ) : null}

      <section className="grid gap-2">
        <Table aria-label="Evidence">
          <TableHeader>
            <TableRow>
              <TableHead>Fact</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Age</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {item.evidence.map((row) => (
              <TableRow key={`${row.source}:${row.fact}`}>
                <TableCell className="whitespace-normal">{row.fact}</TableCell>
                <TableCell className="mono text-xs whitespace-normal text-fg-muted">
                  {row.source}
                </TableCell>
                <TableCell className="text-xs whitespace-nowrap">
                  <span>{formatAgo(row.at, nowMs)}</span>
                  {row.stale ? (
                    <StaleMarker confirmedAt={row.at} nowMs={nowMs} className="ml-2" />
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {Body && !planBlock ? <Body item={item} /> : null}

      {item.note ? <p className="text-sm text-fg-muted">{item.note}</p> : null}

      <p className="text-sm">
        <span className="font-medium">Why it is here. </span>
        {item.rankReason}
      </p>

      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <Link to={item.entity.href} className="text-fg-accent underline-offset-2 hover:underline">
          Open {item.entity.name}
        </Link>
        <Link to={item.report.href} className="text-fg-accent underline-offset-2 hover:underline">
          {item.report.label}
        </Link>
      </p>

      {mode ? (
        <DispositionForm
          mode={mode}
          busy={busy}
          error={error}
          timeZone={timeZone}
          onCancel={() => {
            setMode(null);
            setError(null);
          }}
          onSubmit={(d) => void run(() => onDispose(d), true)}
        />
      ) : null}

      <div className="flex flex-wrap gap-2">
        {disposition ? null : (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setMode("snooze")}
            >
              Snooze
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setMode("dismiss")}
            >
              Dismiss
            </Button>
          </>
        )}
        {canDeclare && !isDeclareSuggestion(item.secondary) ? (
          <Button type="button" variant="outline" onClick={() => setDeclaring(true)}>
            Declare incident
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={(e) => assistant.openPanel(e.currentTarget)}>
          Ask about this
        </Button>
      </div>
      {onDeclare ? (
        <DeclareIncidentDialog
          open={declaring}
          onOpenChange={setDeclaring}
          itemTitle={item.title}
          entityName={item.entity.name}
          defaultSeverity={defaultSeverity(item)}
          onDeclare={onDeclare}
        />
      ) : null}
    </article>
  );
}
