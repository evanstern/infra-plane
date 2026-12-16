// Settings in five tabs (spec 163 D2 to D6): the tabs, the sentence on top, and the section row
// that opens in place. A section's body keeps the data and forms it always had; it only reports a
// state (a sentence in words, whether it needs attention, a mark) so the row can say where it
// stands. All panels and bodies stay mounted (hidden when not shown) so every state is known on
// load and each section loads its data as before.
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useSearchParams } from "react-router";
import {
  resolveSettingsLocation,
  SETTINGS_TABS,
  type SettingsSectionId,
  type SettingsTabId,
  settingsBrief,
} from "~/lib/settings-sections";

export type SettingsSectionMark = "ok" | "fail" | "checked";

export type SettingsSectionStatus = {
  /** A sentence in words, built from data the section already loads. */
  state: string;
  /** True only where the data already says something is wrong. */
  attention: boolean;
  mark?: SettingsSectionMark;
};

type Store = {
  statuses: Partial<Record<SettingsSectionId, SettingsSectionStatus>>;
  report: (id: SettingsSectionId, status: SettingsSectionStatus) => void;
};

const StoreContext = createContext<Store | null>(null);
const SectionContext = createContext<SettingsSectionId | null>(null);

/** A setter for the section this body sits in. Outside the shell (a test, a lone render) it does nothing. */
export function useSettingsSectionStatus(): (status: SettingsSectionStatus) => void {
  const store = useContext(StoreContext);
  const id = useContext(SectionContext);
  const report = store?.report;
  return useCallback(
    (status: SettingsSectionStatus) => {
      if (report && id) report(id, status);
    },
    [report, id],
  );
}

/** Reports `status` whenever it changes; `null` reports nothing (the row keeps "Loading…"). */
export function useReportSettingsSection(status: SettingsSectionStatus | null): void {
  const set = useSettingsSectionStatus();
  const state = status?.state;
  const attention = status?.attention;
  const mark = status?.mark;
  useEffect(() => {
    if (state === undefined || attention === undefined) return;
    set({ state, attention, ...(mark ? { mark } : {}) });
  }, [set, state, attention, mark]);
}

/** The status of a section that could not be read. */
export const COULD_NOT_BE_READ: SettingsSectionStatus = {
  state: "Could not be read.",
  attention: true,
  mark: "fail",
};

/** "1 host", "3 hosts". */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

// Existing hooks for tests and e2e: the wrapper carries what the card used to.
const TESTIDS: Partial<Record<SettingsSectionId, string>> = {
  "host-access": "host-access",
  "skipped-disks": "backup-skip",
  "mcp-servers": "mcp-servers",
  models: "models",
  notifications: "notifications",
  "expiry-windows": "expiry-windows",
  wikis: "wikis",
  "audit-export": "audit-export",
  "adapter-plugins": "plugins",
};

const MARK_TEXT: Record<SettingsSectionMark, string> = {
  ok: "OK",
  fail: "Needs attention",
  checked: "Checked",
};

const MARK_CLASS: Record<SettingsSectionMark, string> = {
  ok: "border-transparent bg-secondary text-secondary-foreground",
  fail: "border-transparent bg-destructive text-white",
  checked: "text-foreground",
};

function labelOf(id: SettingsSectionId): string {
  for (const t of SETTINGS_TABS) {
    const s = t.sections.find((x) => x.id === id);
    if (s) return s.label;
  }
  return id;
}

/** One section: a line (name, state, mark) that opens its body in place. */
export function SettingsSection({
  id,
  open,
  onToggle,
  children,
}: {
  id: SettingsSectionId;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const store = useContext(StoreContext);
  const status = store?.statuses[id];
  const buttonId = `settings-${id}-button`;
  const bodyId = `settings-${id}-body`;
  const stateId = `settings-${id}-state`;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <SectionContext.Provider value={id}>
      <li id={id} data-testid={TESTIDS[id]} className="border-b last:border-b-0">
        <div className="relative flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50">
          <h2 className="text-sm font-medium sm:w-44">
            <button
              type="button"
              id={buttonId}
              aria-expanded={open}
              aria-controls={bodyId}
              aria-describedby={stateId}
              onClick={onToggle}
              className="flex items-center gap-2 text-left after:absolute after:inset-0 after:content-['']"
            >
              <Chevron className="size-4 shrink-0" aria-hidden="true" />
              {labelOf(id)}
            </button>
          </h2>
          <span
            id={stateId}
            className="min-w-0 flex-1 basis-full text-sm text-muted-foreground sm:basis-0"
          >
            {status?.state ?? "Loading…"}
          </span>
          {status?.mark ? (
            <span
              data-slot="settings-mark"
              data-mark={status.mark}
              className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-medium ${MARK_CLASS[status.mark]}`}
            >
              {MARK_TEXT[status.mark]}
            </span>
          ) : null}
        </div>
        <div
          role="region"
          id={bodyId}
          aria-labelledby={buttonId}
          hidden={!open}
          className="space-y-4 px-4 pb-4 pt-2"
        >
          {children}
        </div>
      </li>
    </SectionContext.Provider>
  );
}

/**
 * The tabs, the sentence and the sections. `bodies` holds each section's body; every section of the
 * registry should have one.
 */
export function SettingsShell({
  bodies,
}: {
  bodies: Partial<Record<SettingsSectionId, ReactNode>>;
}) {
  const [, setParams] = useSearchParams();
  const location = useLocation();
  const [statuses, setStatuses] = useState<Store["statuses"]>({});
  const [openIds, setOpenIds] = useState<ReadonlySet<SettingsSectionId>>(new Set());
  const [defaultTab, setDefaultTab] = useState<SettingsTabId | null>(null);
  const tabRefs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>({});

  const report = useCallback((id: SettingsSectionId, status: SettingsSectionStatus) => {
    setStatuses((all) => {
      const prev = all[id];
      if (
        prev &&
        prev.state === status.state &&
        prev.attention === status.attention &&
        prev.mark === status.mark
      ) {
        return all;
      }
      return { ...all, [id]: status };
    });
  }, []);
  const store = useMemo<Store>(() => ({ statuses, report }), [statuses, report]);

  const provided = useMemo(
    () => SETTINGS_TABS.flatMap((t) => t.sections.map((s) => s.id)).filter((id) => bodies[id]),
    [bodies],
  );
  const loading = provided.some((id) => statuses[id] === undefined);
  const attention = provided.filter((id) => statuses[id]?.attention);
  const resolved = resolveSettingsLocation(location.search, location.hash, attention);

  // With no tab or section in the address, open on the first tab with attention, once everything
  // has reported; a tab the operator picks (?tab=) wins from then on.
  useEffect(() => {
    if (!loading && defaultTab === null) setDefaultTab(resolved.tab);
  }, [loading, defaultTab, resolved.tab]);
  const selected: SettingsTabId = resolved.explicit ? resolved.tab : (defaultTab ?? "general");

  // A deep link opens its section and scrolls it into view.
  const wanted = resolved.open;
  useEffect(() => {
    if (!wanted) return;
    setOpenIds((all) => (all.has(wanted) ? all : new Set(all).add(wanted)));
    const frame = requestAnimationFrame(() => {
      document.getElementById(wanted)?.scrollIntoView?.({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted, location.search, location.hash]);

  function select(tab: SettingsTabId) {
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set("tab", tab);
        next.delete("open");
        return next;
      },
      { replace: true },
    );
  }

  function onKeyDown(event: React.KeyboardEvent, index: number) {
    const last = SETTINGS_TABS.length - 1;
    let to: number | null = null;
    if (event.key === "ArrowRight") to = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft") to = index === 0 ? last : index - 1;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = last;
    if (to === null) return;
    event.preventDefault();
    const tab = SETTINGS_TABS[to];
    if (!tab) return;
    select(tab.id);
    tabRefs.current[tab.id]?.focus();
  }

  function toggle(id: SettingsSectionId) {
    setOpenIds((all) => {
      const next = new Set(all);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <StoreContext.Provider value={store}>
      <p className="text-sm text-muted-foreground" data-slot="settings-brief">
        {settingsBrief(attention, loading)}
      </p>
      <div role="tablist" aria-label="Settings groups" className="flex flex-wrap gap-2 border-b">
        {SETTINGS_TABS.map((tab, index) => {
          const count = tab.sections.filter((s) => statuses[s.id]?.attention).length;
          const active = tab.id === selected;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={`settings-tab-${tab.id}`}
              aria-selected={active}
              aria-controls={`settings-panel-${tab.id}`}
              aria-label={
                count > 0
                  ? `${tab.label}, ${count} ${count === 1 ? "needs" : "need"} attention`
                  : undefined
              }
              tabIndex={active ? 0 : -1}
              className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm ${
                active
                  ? "border-foreground font-medium"
                  : "border-transparent text-muted-foreground"
              }`}
              onClick={() => select(tab.id)}
              onKeyDown={(e) => onKeyDown(e, index)}
            >
              {tab.label}
              {count > 0 ? (
                <span
                  aria-hidden="true"
                  data-slot="settings-tab-count"
                  className="inline-flex min-w-5 justify-center rounded-md bg-destructive px-1.5 text-xs font-medium text-white"
                >
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {SETTINGS_TABS.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`settings-panel-${tab.id}`}
          aria-labelledby={`settings-tab-${tab.id}`}
          hidden={tab.id !== selected}
        >
          <ul className="rounded-lg border">
            {tab.sections.map((s) =>
              bodies[s.id] ? (
                <SettingsSection
                  key={s.id}
                  id={s.id}
                  open={openIds.has(s.id)}
                  onToggle={() => toggle(s.id)}
                >
                  {bodies[s.id]}
                </SettingsSection>
              ) : null,
            )}
          </ul>
        </div>
      ))}
    </StoreContext.Provider>
  );
}
