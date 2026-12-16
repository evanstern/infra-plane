import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { cn } from "../../lib/utils";

/** One tab: its id (also its URL hash), its label, an optional count and what it holds. */
export interface SectionTab {
  id: string;
  label: string;
  /** A count shown beside the label, for example the number of steps. */
  count?: number;
  content: ReactNode;
}

export interface SectionTabsProps {
  tabs: readonly SectionTab[];
  /** The label of the tab bar for assistive technology. */
  label: string;
  /** The selected tab when the caller controls it. */
  value?: string;
  /** The tab selected at first when uncontrolled; the first tab otherwise. */
  defaultValue?: string;
  onValueChange?: (id: string) => void;
  /**
   * Keeps the selected tab in the URL hash (`#checks`), so a link opens one. A hash that names no
   * tab present on the page is ignored.
   */
  hashSync?: boolean;
  className?: string;
}

/**
 * The sections of a page as a tab bar (TASK-158, round 2): an ARIA tablist with arrow-key,
 * Home and End movement, one panel shown at a time. A tab with nothing behind it is left out by
 * the caller. Rows that open in place are a different kind of thing; this is for sections of a
 * different purpose.
 */
export function SectionTabs({
  tabs,
  label,
  value,
  defaultValue,
  onValueChange,
  hashSync = false,
  className,
}: SectionTabsProps) {
  const base = useId();
  const [inner, setInner] = useState(defaultValue);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const wanted = value ?? inner;
  const selected = tabs.find((t) => t.id === wanted) ?? tabs[0];
  const ids = tabs.map((t) => t.id).join("|");
  // Hold the latest callback so the listeners below never go stale.
  const onChange = useRef(onValueChange);
  onChange.current = onValueChange;

  useEffect(() => {
    if (!hashSync) return;
    const fromHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id !== "" && ids.split("|").includes(id)) {
        setInner(id);
        onChange.current?.(id);
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("popstate", fromHash);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      window.removeEventListener("popstate", fromHash);
    };
  }, [hashSync, ids]);

  if (!selected) return null;

  const select = (id: string) => {
    setInner(id);
    onValueChange?.(id);
    // replaceState keeps the history clean (a tab is not a page) and does not scroll.
    if (hashSync) window.history.replaceState(window.history.state, "", `#${id}`);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === selected.id);
    const next =
      e.key === "ArrowRight"
        ? (i + 1) % tabs.length
        : e.key === "ArrowLeft"
          ? (i - 1 + tabs.length) % tabs.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : -1;
    const target = tabs[next];
    if (!target) return;
    e.preventDefault();
    select(target.id);
    refs.current[target.id]?.focus();
  };

  return (
    <div data-slot="section-tabs" className={cn("flex flex-col gap-4", className)}>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto border-b border-border"
      >
        {tabs.map((t) => {
          const on = t.id === selected.id;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-selected={on}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => select(t.id)}
              className={cn(
                "-mb-px inline-flex min-h-9 items-center gap-1.5 border-b-2 px-3 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-fg text-fg" : "border-transparent text-fg-muted hover:text-fg",
              )}
            >
              {t.label}
              {t.count !== undefined ? (
                <span className="mono text-xs text-fg-muted tabular-nums">{t.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel-${selected.id}`}
        aria-labelledby={`${base}-tab-${selected.id}`}
        data-tab={selected.id}
        className="flex flex-col gap-5"
      >
        {selected.content}
      </div>
    </div>
  );
}
