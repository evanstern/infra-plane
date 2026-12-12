import type { ConfirmationEntry, ConfirmationView } from "@infra-plane/contracts";
import { Check, Pencil } from "lucide-react";
import { useId, useState } from "react";
import { Link } from "react-router";
import { cn } from "../../lib/utils";
import { ActorTag, type ActorTagProps } from "./actor-tag";
import { DiffBlock } from "./diff-block";
import { StatePill } from "./display-blocks";
import { EffectMark } from "./effect-mark";

/** The mark of a `record` effect (additions 4.10): a write that asks first. */
export function AsksFirstMark() {
  return (
    <span
      data-slot="effect-mark"
      data-effect="record"
      className="inline-flex items-center gap-1 align-[1px] text-sm font-normal text-fg-muted"
    >
      <Check aria-hidden="true" className="size-3" />
      asks first
      <span className="sr-only">: writes a record after you confirm</span>
    </span>
  );
}

/** "Snooze 2 items until Monday 09:00?" as what was written: the same words, closed with a stop. */
const writtenText = (summary: string): string => summary.replace(/\?\s*$/, "").trim();

/** A list under a label, for the decision fields of an entry. */
function EntryList({ label, items }: { label: string; items: readonly string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <dt className="font-medium text-fg-muted">{label}</dt>
      <dd className="m-0">
        <ul className="m-0 grid list-disc gap-0.5 pl-5">
          {items.map((i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {i}
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}

/**
 * The exact lesson or decision a capture writes (spec 072): title, body, decision fields, tags and
 * source links, as they will be stored. Plain text with its line breaks; nothing is rendered as markup.
 */
export function EntryPreview({ entry }: { entry: ConfirmationEntry }) {
  return (
    <div
      data-slot="confirmation-entry"
      className="grid gap-1.5 rounded-md border border-border bg-bg-subtle p-2 text-sm"
    >
      <p className="m-0 font-bold [overflow-wrap:anywhere]">
        <span className="mr-2 font-normal text-fg-muted">{entry.type}</span>
        {entry.title}
      </p>
      <dl className="m-0 grid gap-1.5">
        {entry.type === "decision" ? (
          <>
            {entry.context ? (
              <div>
                <dt className="font-medium text-fg-muted">Context</dt>
                <dd className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {entry.context}
                </dd>
              </div>
            ) : null}
            <EntryList label="Options" items={entry.options ?? []} />
            {entry.choice ? (
              <div>
                <dt className="font-medium text-fg-muted">Choice</dt>
                <dd className="m-0 [overflow-wrap:anywhere]">{entry.choice}</dd>
              </div>
            ) : null}
            <EntryList label="Reasons" items={entry.reasons ?? []} />
          </>
        ) : null}
        {entry.body.trim() !== "" ? (
          <div>
            <dt className="font-medium text-fg-muted">
              {entry.type === "decision" ? "Notes" : "Body"}
            </dt>
            <dd className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.body}</dd>
          </div>
        ) : null}
        <div>
          <dt className="font-medium text-fg-muted">Tags</dt>
          <dd className="m-0 mono">{entry.tags.length > 0 ? entry.tags.join(", ") : "none"}</dd>
        </div>
        <EntryList
          label="Sources"
          items={entry.sources.map((s) => (s.title ? `${s.title}: ${s.ref}` : s.ref))}
        />
      </dl>
    </div>
  );
}

/** Where a settled write's result lives: a link for a path or a URL, plain code for a URN. */
function SettledLink({ link }: { link: { href: string; label: string } }) {
  if (link.href.startsWith("/")) {
    return (
      <Link
        to={link.href}
        data-slot="confirmation-link"
        className="font-medium text-fg-accent underline-offset-2 hover:underline"
      >
        {link.label}
      </Link>
    );
  }
  if (/^https?:\/\//.test(link.href)) {
    return (
      <a
        href={link.href}
        target="_blank"
        rel="noreferrer noopener"
        data-slot="confirmation-link"
        className="font-medium text-fg-accent underline-offset-2 hover:underline"
      >
        {link.label}
      </a>
    );
  }
  return (
    <code data-slot="confirmation-urn" className="mono text-fg-muted [overflow-wrap:anywhere]">
      {link.label}
    </code>
  );
}

export interface ConfirmationProps {
  confirmation: ConfirmationView;
  /** The operator who asked, for the settled line's actor tag. */
  actor: Pick<ActorTagProps, "kind" | "name">;
  /** The page clock: a pending confirmation past `expiresAt` reads as expired. */
  nowMs: number;
  busy?: boolean;
  /** A refusal from the last click, as text. */
  error?: string | null;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  onUndo: () => void;
  className?: string;
}

/**
 * A record write the assistant asked for (additions 4.11, SPEC 11.8). Inline, with no border, no
 * fill and no band: it reads as part of the answer, and only a plan uses the plan card. One bold
 * question with the "asks first" mark; every record on its own line with its pill and id; one line
 * saying the record is infra-plane's own; the reason field, Confirm and Cancel on one line, with
 * text saying why Confirm is disabled. A settled confirmation is one line.
 */
export function Confirmation({
  confirmation: c,
  actor,
  nowMs,
  busy = false,
  error,
  onConfirm,
  onCancel,
  onUndo,
  className,
}: ConfirmationProps) {
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const expired = c.state === "pending" && nowMs > 0 && nowMs >= Date.parse(c.expiresAt);
  const needReason = c.reasonRequired && reason.trim() === "";
  const written = writtenText(c.summary);
  // Undo is offered for a window after the write (spec 072): the server refuses it after that too.
  const undoOpen =
    c.canUndo && (c.undoUntil === undefined || nowMs === 0 || nowMs < Date.parse(c.undoUntil));
  return (
    <fieldset
      data-slot="confirmation"
      data-state={expired ? "expired" : c.state}
      className={cn("m-0 mt-2 min-w-0 max-w-[560px] border-0 p-0 text-base", className)}
    >
      <legend className="sr-only">Confirm a record write</legend>
      {c.state === "pending" && !expired ? (
        <div className="grid gap-1.5">
          <p className="m-0 leading-normal">
            <span className="font-bold">{c.summary}</span>{" "}
            {c.mark === "run" ? <EffectMark effect="run" /> : <AsksFirstMark />}
          </p>
          {c.entry ? <EntryPreview entry={c.entry} /> : null}
          {c.diff ? (
            <div data-slot="confirmation-diff" className="min-w-0 rounded-md border border-border">
              <DiffBlock payload={c.diff} />
            </div>
          ) : null}
          <ul
            aria-label="Records that will be written"
            className="m-0 grid list-none gap-1 p-0 text-sm"
          >
            {c.records.map((r) => (
              <li key={`${r.kind}:${r.id}`} className="flex items-start gap-2 leading-5">
                {r.state ? (
                  <span className="flex-none">
                    <StatePill state={r.state} />
                  </span>
                ) : null}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {r.label} <span className="mono text-fg-muted">{r.id}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="m-0 text-sm text-fg-muted">
            {c.mark === "run"
              ? "Starts an agent run that reads and proposes plans. It cannot change anything, so there is no plan to approve yet."
              : c.note
                ? c.note
                : "A record of infra-plane's own. Nothing outside it changes, so there is no plan."}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="sr-only" htmlFor={reasonId}>
              Reason, kept in the audit log
            </label>
            <input
              id={reasonId}
              type="text"
              maxLength={200}
              value={reason}
              placeholder="Reason, kept in the audit log"
              onChange={(e) => setReason(e.target.value)}
              className="h-7 min-w-0 flex-[1_1_150px] rounded-md border border-border-strong bg-bg-input px-2 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
            <button
              type="button"
              disabled={busy || needReason}
              onClick={() => onConfirm(reason.trim())}
              className="inline-flex h-7 items-center rounded-md border border-bg-primary bg-bg-primary px-3 text-base font-medium text-fg-on-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:border-border disabled:bg-bg-disabled disabled:text-fg-disabled"
            >
              Confirm
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="inline-flex h-7 items-center rounded-md border border-border-strong bg-bg-button px-3 text-base font-medium text-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:text-fg-disabled"
            >
              Cancel
            </button>
          </div>
          {needReason ? (
            <p data-slot="confirm-hint" className="m-0 text-sm text-fg-muted">
              Give a reason to confirm.
            </p>
          ) : null}
        </div>
      ) : (
        <p data-slot="confirmation-settled" className="m-0 flex items-start gap-2 text-sm">
          {c.state === "confirmed" ? (
            <Check aria-hidden="true" className="mt-0.5 size-3.5 flex-none text-ic-ok" />
          ) : (
            <Pencil aria-hidden="true" className="mt-0.5 size-3.5 flex-none text-ic-neutral" />
          )}
          {expired ? (
            <span>Expired. Nothing was written. Ask again.</span>
          ) : c.state === "cancelled" ? (
            <span>Cancelled. Nothing was written.</span>
          ) : c.state === "failed" ? (
            <span>Nothing was written. {c.message ?? "The write did not run."}</span>
          ) : c.state === "undone" ? (
            <span>
              <ActorTag {...actor} /> <span className="text-fg-muted">via assistant</span> undid:{" "}
              {written}. The write was undone, and both writes are in the audit log.
            </span>
          ) : (
            <span>
              <ActorTag {...actor} /> <span className="text-fg-muted">via assistant</span> wrote:{" "}
              {written}. The reason is in the audit log.
              {undoOpen ? (
                <>
                  {" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onUndo}
                    className="inline cursor-pointer border-0 bg-transparent p-0 font-medium text-fg-accent underline-offset-2 hover:underline"
                  >
                    Undo
                  </button>
                </>
              ) : null}
              {c.link ? (
                <>
                  {" "}
                  <SettledLink link={c.link} />
                </>
              ) : null}
              {c.diff && c.note ? <span className="text-fg-muted"> {c.note}</span> : null}
              {c.message ? <span className="text-fg-muted"> {c.message}</span> : null}
            </span>
          )}
        </p>
      )}
      {error ? (
        <p
          role="alert"
          data-slot="confirmation-error"
          className="m-0 mt-1 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
