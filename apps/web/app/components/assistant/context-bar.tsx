import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ViewInfo } from "~/lib/views";
import { ViewGlyph } from "./view-icon";

/**
 * The context bar (SPEC 11.3, spec 033 D3): one disclosure button pinned under the panel header,
 * naming the view the panel is looking at. Before assist profiles exist (TASK-94) there are no
 * tools: it says so, expanded and collapsed, and has nothing to "leave out".
 *
 * A page change changes the text in place, flashes the line once (not under reduced motion) and,
 * once the conversation has a turn, is announced politely.
 */
export function ContextBar({
  view,
  hasTurns,
  expanded,
  onExpandedChange,
}: {
  view: ViewInfo;
  hasTurns: boolean;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const detailId = useId();
  const [announcement, setAnnouncement] = useState("");
  const [flash, setFlash] = useState(0);
  const previousKey = useRef(view.key);
  const turnsRef = useRef(hasTurns);
  turnsRef.current = hasTurns;

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a changed view key counts
  useEffect(() => {
    if (previousKey.current === view.key) return;
    previousKey.current = view.key;
    setFlash((n) => n + 1);
    if (turnsRef.current) setAnnouncement(`Now looking at ${view.name}. No tools here yet.`);
  }, [view.key]);

  return (
    <div data-slot="context-bar" className="relative flex-none border-b bg-bg">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => onExpandedChange(!expanded)}
        className="relative flex h-[34px] w-full items-center gap-2 px-3.5 text-left text-xs outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-nav:h-10"
      >
        {flash > 0 ? (
          <span
            key={flash}
            aria-hidden="true"
            data-slot="context-flash"
            className="pointer-events-none absolute inset-0 motion-safe:animate-[ctxb-flash_1.2s_ease-out]"
          />
        ) : null}
        <span className="inline-flex flex-none text-ic-neutral">
          <ViewGlyph icon={view.icon} />
        </span>
        <span className="min-w-0 truncate text-[13px] text-fg">{view.name}</span>
        <span className="ml-auto flex-none whitespace-nowrap text-fg-muted">No tools yet</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 flex-none text-ic-neutral ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      <div
        id={detailId}
        hidden={!expanded}
        data-slot="context-detail"
        className="max-h-[min(240px,32vh)] overflow-y-auto overscroll-contain border-t bg-bg-panel px-3.5 py-2.5 text-xs text-fg-muted"
      >
        <p className="text-fg">This view has no tools yet. Answers come from the cited sources.</p>
        <p className="mt-2">Context sent: none</p>
      </div>
      <p
        role="status"
        aria-live="polite"
        aria-label="Context change"
        data-slot="context-announce"
        className="sr-only"
      >
        {announcement}
      </p>
    </div>
  );
}
