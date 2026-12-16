import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { cn } from "../../lib/utils";

export interface SectionTab {
  id: string;
  label: string;
  /** A small mono number after the label, for example how many steps or runs. */
  count?: number;
}

/**
 * The tabs of a page's sections (a brief, then tabs). One selected panel shows; the others stay
 * mounted and hidden so their state survives a switch. WAI-ARIA tablist: Left and Right move
 * between tabs, Home and End jump to the first and last, and only the selected tab is in the tab
 * order. Colours are Signal tokens.
 */
export function SectionTabs({
  tabs,
  value,
  onValueChange,
  label,
  panels,
  className,
}: {
  tabs: readonly SectionTab[];
  value: string;
  onValueChange: (id: string) => void;
  /** The tablist's accessible name, for example "Runbook detail". */
  label: string;
  /** The content of each tab, by tab id. */
  panels: Record<string, ReactNode>;
  className?: string;
}) {
  const uid = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const tabId = (id: string) => `${uid}-tab-${id}`;
  const panelId = (id: string) => `${uid}-panel-${id}`;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = tabs.findIndex((t) => t.id === value);
    let next = -1;
    if (event.key === "ArrowRight") next = (at + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (at - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = tabs[next] as SectionTab;
    onValueChange(target.id);
    refs.current[target.id]?.focus();
  }

  return (
    <div data-slot="section-tabs" className={className}>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto border-b border-border"
      >
        {tabs.map((t) => {
          const selected = t.id === value;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={tabId(t.id)}
              aria-selected={selected}
              aria-controls={panelId(t.id)}
              tabIndex={selected ? 0 : -1}
              onClick={() => onValueChange(t.id)}
              className={cn(
                "-mb-px flex flex-none items-center gap-1.5 border-b-2 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "border-ic-accent font-medium text-fg"
                  : "border-transparent text-fg-muted hover:text-fg",
              )}
            >
              {t.label}
              {t.count !== undefined ? (
                <span className="mono text-xs text-fg-muted">{t.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={panelId(t.id)}
          aria-labelledby={tabId(t.id)}
          hidden={t.id !== value}
          className="pt-4"
        >
          {panels[t.id]}
        </div>
      ))}
    </div>
  );
}
