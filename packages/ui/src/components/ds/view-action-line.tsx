import { Undo2 } from "lucide-react";
import { cn } from "../../lib/utils";

/**
 * The view action line (additions §4.9, SPEC 11.9): one quiet line in the conversation saying what
 * the assistant did to the page ("Filtered the Timeline to vm:101"), with Undo while it holds.
 * It is not a message from either speaker and not a state: no hue, no band. A refused or undone
 * action says so in words and offers no Undo.
 */
export function ViewActionLine({
  text,
  state = "applied",
  onUndo,
  className,
}: {
  text: string;
  state?: "applied" | "refused" | "undone";
  onUndo?: () => void;
  className?: string;
}) {
  return (
    <p
      data-slot="view-action"
      data-state={state}
      className={cn(
        "m-0 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-dashed border-border-strong px-2.5 py-1.5 text-xs text-fg-muted",
        className,
      )}
    >
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="text-fg">On this page:</span> {text}
        {state === "undone" ? " Undone." : ""}
      </span>
      {state === "applied" && onUndo ? (
        <button
          type="button"
          onClick={onUndo}
          className="ml-auto inline-flex h-6 items-center gap-1 rounded-md border border-border-strong bg-bg-button px-2 text-xs font-medium text-fg outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring max-nav:h-9"
        >
          <Undo2 aria-hidden="true" className="size-3" />
          Undo
        </button>
      ) : null}
    </p>
  );
}
