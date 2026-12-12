import { SuggestionChip } from "@infra-plane/ui/components/ds/suggestion-chip";
import { ArrowDown } from "lucide-react";
import type { PanelSuggestion } from "~/lib/assist";

/**
 * The one fixed-height slot above the prompt field (SPEC 11.4): present once the conversation has
 * a turn, so what it holds never moves the conversation. At the end it holds the view's prompts
 * as one row that scrolls sideways; scrolled up, "Jump to the end"; empty (but still there) while
 * the "Now looking at" card is the last item and in view, and while an answer streams.
 */
export function SuggestionSlot({
  hasTurns,
  card,
  atBottom,
  streaming,
  suggestions,
  onPick,
  onJump,
}: {
  hasTurns: boolean;
  card: "here" | "now" | null;
  atBottom: boolean;
  streaming: boolean;
  suggestions: readonly PanelSuggestion[];
  onPick: (text: string) => void;
  onJump: () => void;
}) {
  if (!hasTurns) return null;
  const state = streaming ? "empty" : !atBottom ? "jump" : card === "now" ? "empty" : "prompts";
  return (
    <div
      data-slot="suggestion-slot"
      data-state={state}
      className="mb-2 flex h-[30px] min-w-0 items-center max-nav:h-9"
    >
      {state === "prompts" ? (
        <div
          data-slot="suggestion-strip"
          className="relative flex h-full min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {suggestions.map((s) => (
            <SuggestionChip key={s.text} text={s.text} effect={s.effect} onPick={onPick} pill />
          ))}
        </div>
      ) : null}
      {state === "jump" ? (
        <div className="flex h-full items-center px-3.5">
          <button
            type="button"
            onClick={onJump}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-strong bg-bg-button px-2.5 text-xs font-medium text-fg outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring max-nav:h-9"
          >
            <ArrowDown aria-hidden="true" className="size-3.5" />
            Jump to the end
          </button>
        </div>
      ) : null}
    </div>
  );
}
