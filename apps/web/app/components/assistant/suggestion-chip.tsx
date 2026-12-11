import { cn } from "@infra-plane/ui/lib/utils";

/** One suggested prompt as a button. Choosing it hands its text to the prompt field. */
export function SuggestionChip({
  text,
  onPick,
  pill = false,
}: {
  text: string;
  onPick: (text: string) => void;
  /** The one-row strip above the prompt field uses pills; the cards use full-width rows. */
  pill?: boolean;
}) {
  return (
    <button
      type="button"
      data-slot="suggestion-chip"
      onClick={() => onPick(text)}
      className={cn(
        "flex items-center border border-border-strong bg-bg-button text-left text-[13px] font-medium text-fg outline-none hover:border-ring hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring",
        pill
          ? "h-7 flex-none whitespace-nowrap rounded-full px-2.5 text-xs max-nav:h-9"
          : "min-h-[34px] w-full rounded-md px-2.5 py-1",
      )}
    >
      {text}
    </button>
  );
}
