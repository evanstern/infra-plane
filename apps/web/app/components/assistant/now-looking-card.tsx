import { useConversationScroll } from "@infra-plane/ui/components/ai/conversation";
import { SuggestionChip } from "@infra-plane/ui/components/ds/suggestion-chip";
import { useEffect, useRef } from "react";
import type { PanelSuggestion } from "~/lib/assist";
import type { ViewInfo } from "~/lib/views";
import { ViewGlyph } from "./view-icon";

/**
 * The card a page change appends to the conversation (SPEC 11.4): the new view's name and its
 * suggested prompts. At most one is shown. It is not a message from either speaker, so it has a
 * quiet outline and no band.
 *
 * Scroll rule: when the card appears and the reader is at the end, the conversation follows its
 * growth; a card taller than the space is shown from its heading. A reader scrolled up is not moved.
 */
export function NowLookingCard({
  view,
  suggestions,
  onPick,
}: {
  view: ViewInfo;
  suggestions: readonly PanelSuggestion[];
  onPick: (text: string) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const scroll = useConversationScroll();
  const atBottomOnArrival = useRef(scroll?.atBottom ?? true);
  atBottomOnArrival.current = scroll?.atBottom ?? true;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new view (a new card) should run this
  useEffect(() => {
    const card = ref.current;
    if (!card || !atBottomOnArrival.current) return;
    // The conversation follows its content on its own; after that settles, a card taller than the
    // scroll area is brought to its heading instead of its end.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const area = card.closest("[data-slot=conversation-scroll]");
        if (area && card.offsetHeight > area.clientHeight) card.scrollIntoView({ block: "start" });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [view.key]);

  return (
    <section
      ref={ref}
      data-slot="now-looking-at"
      aria-labelledby="now-looking-title"
      className="rounded-lg border border-border-strong bg-bg"
    >
      <h3
        id="now-looking-title"
        className="flex items-center gap-2 border-b px-3 py-2 text-[13px] font-normal text-fg-muted"
      >
        <span className="inline-flex flex-none text-ic-accent">
          <ViewGlyph icon={view.icon} />
        </span>
        <span>
          Now looking at <span className="font-semibold text-fg">{view.name}</span>
        </span>
      </h3>
      <div className="grid gap-1.5 px-3 pt-2.5 pb-3">
        {suggestions.map((s) => (
          <SuggestionChip key={s.text} text={s.text} effect={s.effect} onPick={onPick} />
        ))}
      </div>
    </section>
  );
}

/** The one-line history marker before a turn: "Now looking at: <view>", between two rules. */
export function ViewMarker({ name }: { name: string }) {
  return (
    <p
      data-slot="view-marker"
      className="flex items-center gap-2.5 text-xs text-fg-muted before:h-px before:flex-1 before:bg-border-strong after:h-px after:flex-1 after:bg-border-strong"
    >
      <span>
        <span>Now looking at:</span> <span className="text-fg">{name}</span>
      </span>
    </p>
  );
}
