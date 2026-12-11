import { Globe, MousePointerClick, Undo2, X } from "lucide-react";
import { cn } from "../../lib/utils";

/**
 * The chip in the prompt field (additions §4.9, ADR-0025 item 9). It is for a selection only: the
 * view is named by the context bar. A selection chip has an icon, a label ("item: Disk pressure
 * on vm-example-03") and a remove button named "Remove <label> from the context". When the view
 * has been left out, `fallback` draws the dashed "whole realm, not this view" chip, whose button
 * sends the view again.
 */
export function ContextChip({
  label,
  onRemove,
  fallback = false,
  onRestore,
  className,
}: {
  label: string;
  /** Selection chip: removes the selection from the context. */
  onRemove?: () => void;
  /** The dashed chip shown after "Leave this view out". */
  fallback?: boolean;
  /** Fallback chip: sends the view again. */
  onRestore?: () => void;
  className?: string;
}) {
  const Icon = fallback ? Globe : MousePointerClick;
  return (
    <span
      data-slot="context-chip"
      data-fallback={fallback ? "" : undefined}
      data-selection={fallback ? undefined : ""}
      className={cn(
        "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-full border bg-bg-chip pr-1.5 pl-2 text-xs text-fg",
        fallback ? "border-dashed border-pill-border" : "border-border",
        className,
      )}
    >
      <span className="sr-only">Context: </span>
      <Icon aria-hidden="true" className="size-3 flex-none text-ic-neutral" />
      <span className="min-w-0 truncate">{label}</span>
      {fallback && onRestore ? (
        <button
          type="button"
          aria-label="Send this view with the question again"
          onClick={onRestore}
          className="inline-flex size-4 flex-none items-center justify-center rounded-full outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Undo2 aria-hidden="true" className="size-3" />
        </button>
      ) : null}
      {!fallback && onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${label} from the context`}
          onClick={onRemove}
          className="inline-flex size-4 flex-none items-center justify-center rounded-full outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-3" />
        </button>
      ) : null}
    </span>
  );
}
