// The one-line row inside a Settings section (spec 164 D1): the name that identifies the thing, its
// state in words, a mark only where something is wrong or was just checked (text plus icon, never
// colour alone), then its actions. Everything else is in the row's Edit or Details dialog.
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { Check, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export type RowMarkKind = "pass" | "fail";

const MARK_TEXT: Record<RowMarkKind, string> = { pass: "Passes", fail: "Fails" };

/** A mark: an icon and a word. `text` replaces the default word ("Passes", "Fails"). */
export function RowMark({ kind, text }: { kind: RowMarkKind; text?: string }) {
  const Icon = kind === "pass" ? Check : TriangleAlert;
  return (
    <span
      data-slot="row-mark"
      data-mark={kind}
      className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${
        kind === "fail"
          ? "border-transparent bg-destructive text-white"
          : "border-transparent bg-secondary text-secondary-foreground"
      }`}
    >
      <Icon className="size-3" aria-hidden="true" />
      {text ?? MARK_TEXT[kind]}
    </span>
  );
}

/** The list of rows in a section. */
export function SettingsRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="divide-y rounded-md border">
      {children}
    </ul>
  );
}

export function SettingsRow({
  name,
  mono = false,
  state,
  mark,
  markText,
  actions,
  ariaLabel,
  testId,
  attrs,
}: {
  name: ReactNode;
  mono?: boolean;
  /** The state in words. */
  state?: ReactNode;
  mark?: RowMarkKind | null | undefined;
  markText?: string;
  /** At most the section's check verb and Edit (or Details). */
  actions?: ReactNode;
  ariaLabel?: string;
  testId?: string;
  /** Extra data attributes (existing hooks for tests and e2e). */
  attrs?: Record<string, string>;
}) {
  return (
    <li
      aria-label={ariaLabel}
      data-slot="settings-row"
      {...(testId ? { "data-testid": testId } : {})}
      {...attrs}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2"
    >
      <span className={`text-sm font-medium sm:w-48 ${mono ? "mono" : ""}`}>{name}</span>
      <span className="min-w-0 flex-1 basis-full text-sm text-muted-foreground sm:basis-0">
        {state}
      </span>
      {mark ? <RowMark kind={mark} {...(markText ? { text: markText } : {})} /> : null}
      {actions ? <span className="flex shrink-0 items-center gap-2">{actions}</span> : null}
    </li>
  );
}

/** A dialog for a row's Edit or Details: a title, the body, and a Close button. */
export function RowDialog({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent
        title={title}
        {...(description ? { description } : {})}
        className={`top-[8vh] max-h-[84vh] ${wide ? "w-[min(56rem,calc(100vw-1.5rem))]" : ""}`}
      >
        <div className="grid gap-4 overflow-y-auto p-4">
          <h3 className="text-lg font-semibold">{title}</h3>
          {children}
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Label and value pairs, for a Details dialog whose section has no form of its own. */
export function DetailList({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
