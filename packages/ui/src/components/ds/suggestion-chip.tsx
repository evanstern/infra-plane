import { cn } from "../../lib/utils";
import { EFFECT_MARKS, type Effect, EffectMark } from "./effect-mark";

/**
 * A suggested prompt as a button (additions §4.9): the prompt text, then the mark of the strongest
 * effect of its turn. In the row above the prompt field it is a pill on one line that does not
 * wrap; in the cards it is a full-width row. Choosing it hands the text to the prompt field.
 */
export function SuggestionChip({
  text,
  effect = "read",
  onPick,
  pill = false,
  className,
}: {
  text: string;
  effect?: Effect;
  onPick: (text: string) => void;
  pill?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-slot="suggestion-chip"
      data-effect={effect}
      onClick={() => onPick(text)}
      title={EFFECT_MARKS[effect].note ? EFFECT_MARKS[effect].spoken : undefined}
      className={cn(
        "flex items-center gap-2 border border-border-strong bg-bg-button text-left text-[13px] font-medium text-fg outline-none hover:border-ring hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring",
        pill
          ? "h-7 flex-none whitespace-nowrap rounded-full px-2.5 text-xs max-nav:h-9"
          : "min-h-[34px] w-full rounded-md px-2.5 py-1",
        className,
      )}
    >
      <span className={cn("min-w-0", pill ? "" : "flex-1")}>{text}</span>
      {effect === "read" ? null : (
        <EffectMark effect={effect} className={pill ? undefined : "ml-auto"} />
      )}
    </button>
  );
}
