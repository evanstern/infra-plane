import { SuggestionChip } from "@infra-plane/ui/components/ds/suggestion-chip";
import type { PanelSuggestion } from "~/lib/assist";

/** The empty panel's card (SPEC 11.4): the view's suggested prompts under "Here I can". */
export function HereICanCard({
  suggestions,
  onPick,
}: {
  suggestions: readonly PanelSuggestion[];
  onPick: (text: string) => void;
}) {
  return (
    <section
      data-slot="here-i-can"
      aria-labelledby="here-i-can-title"
      className="rounded-lg border bg-bg"
    >
      <h3 id="here-i-can-title" className="border-b px-3 py-2 text-[13px] font-semibold text-fg">
        Here I can
      </h3>
      <div className="grid gap-1.5 px-3 pt-2.5 pb-3">
        {suggestions.map((s) => (
          <SuggestionChip key={s.text} text={s.text} effect={s.effect} onPick={onPick} />
        ))}
      </div>
    </section>
  );
}
