import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { cn } from "../../lib/utils";

export interface SectionTab {
  id: string;
  label: string;
  /** Shown only when something in the tab needs the operator; omit (or 0) for no count. */
  count?: number;
}

/**
 * Sections of one page as a WAI-ARIA tablist (declutter phase 3, spec 151): one panel shows at a
 * time. Left/Right/Home/End move and select; only the selected tab is in the tab order. A count is a
 * small mono number with an accessible phrase ("3 need you"). Panels come from `panels` (by tab id)
 * or from the `children` render prop; every panel stays mounted and the unselected ones are hidden,
 * so a section keeps its state while another tab is open.
 */
export function SectionTabs({
  tabs,
  value,
  onValueChange,
  label,
  panels,
  children,
  className,
}: {
  tabs: readonly SectionTab[];
  value: string;
  onValueChange: (id: string) => void;
  /** The aria-label of the tablist. */
  label: string;
  panels?: Readonly<Record<string, ReactNode>>;
  children?: (id: string) => ReactNode;
  className?: string;
}) {
  const base = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const tabId = (id: string) => `${base}-tab-${id}`;
  const panelId = (id: string) => `${base}-panel-${id}`;

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = tabs[next];
    if (!target) return;
    onValueChange(target.id);
    refs.current[target.id]?.focus();
  }

  return (
    <div data-slot="section-tabs" className={className}>
      <div
        role="tablist"
        aria-label={label}
        className="mb-4 flex gap-0.5 overflow-x-auto border-b border-[var(--border-strong)]"
      >
        {tabs.map((t, i) => {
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
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                "-mb-px inline-flex h-9 flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap border-0 border-b-2 bg-transparent px-3 text-[13px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] focus-visible:outline-offset-[-2px]",
                selected
                  ? "border-b-[var(--ring)] font-semibold text-[var(--fg)]"
                  : "border-b-transparent",
              )}
            >
              {t.label}
              {t.count ? (
                <>
                  <span
                    aria-hidden="true"
                    data-slot="section-tab-count"
                    className="font-mono text-xs tabular-nums text-[var(--fg-muted)]"
                  >
                    {t.count}
                  </span>
                  <span className="sr-only">{`${t.count} need you`}</span>
                </>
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
          data-slot="section-tab-panel"
        >
          {panels ? panels[t.id] : children?.(t.id)}
        </div>
      ))}
    </div>
  );
}
