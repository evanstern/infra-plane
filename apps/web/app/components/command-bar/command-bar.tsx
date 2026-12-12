import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { cn } from "@infra-plane/ui/lib/utils";
import {
  Box,
  CornerDownLeft,
  FileText,
  MessageSquare,
  Play,
  Search,
  Server,
  Sparkles,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useMatches, useNavigate } from "react-router";
import { useOptionalAssistant } from "~/components/assistant/assistant-provider";
import { type GoTarget, search } from "~/lib/command-search";
import {
  conversationTargets,
  entityTargets,
  pageTargets,
  reportTargets,
  type ScopeTabs,
} from "~/lib/command-sources";
import { type RunEntity, type RunItem, runItemsFor } from "~/lib/commands";
import { listReports } from "~/lib/api";
import { listConversations } from "~/lib/qa-review";
import { useEstateTree } from "~/lib/shell-data";
import { vmAddress } from "~/lib/tree";

const FIELD_LABEL = "Go to, run or ask";

/** One row of the listbox, whatever group it is in. */
type Option =
  | { id: string; section: "goto" | "reports"; target: GoTarget }
  | { id: string; section: "run"; run: RunItem }
  | { id: string; section: "ask"; text: string };

interface Scope {
  entity: RunEntity;
  tabs: ScopeTabs | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** The entity the page is about, read from the route matches' loader data: a VM or a node. */
function useScope(): Scope | null {
  const matches = useMatches();
  return useMemo(() => {
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      if (!m) continue;
      const data = record(m.loaderData);
      const vm = record(data?.vm);
      if (m.params.vmid && vm && typeof vm.name === "string" && typeof vm.vmid === "number") {
        const to = vmAddress(vm.vmid);
        const tabs = Array.isArray(data?.tabs) ? (data.tabs as string[]) : ["overview"];
        return {
          entity: {
            kind: "vm",
            name: vm.name,
            to,
            vm: {
              vmid: vm.vmid,
              status: String(vm.status ?? ""),
              lock: typeof vm.lock === "string" ? vm.lock : null,
              stale: data?.stale === true,
              canBackUp: data?.canBackUp === true,
            },
          },
          tabs: { to, name: vm.name, shown: tabs },
        };
      }
      if (m.params.node) {
        const name = record(data?.node)?.name;
        const node = typeof name === "string" ? name : m.params.node;
        return {
          entity: {
            kind: "node",
            name: node,
            to: `/estate/nodes/${encodeURIComponent(m.params.node)}`,
          },
          tabs: null,
        };
      }
    }
    return null;
  }, [matches]);
}

function useIsMac(): boolean {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return mac;
}

function OptionIcon({ option }: { option: Option }) {
  const cls = "size-4 flex-none text-muted-foreground";
  if (option.section === "run") return <Play aria-hidden className={cls} />;
  if (option.section === "ask") return <Sparkles aria-hidden className={cls} />;
  switch (option.target.group) {
    case "entities":
      return option.target.kind === "Node" ? (
        <Server aria-hidden className={cls} />
      ) : (
        <Box aria-hidden className={cls} />
      );
    case "conversations":
      return <MessageSquare aria-hidden className={cls} />;
    default:
      return <FileText aria-hidden className={cls} />;
  }
}

/**
 * The command bar (spec 035, SPEC 5.2): the header field and the modal dialog it opens. The dialog
 * holds a WAI-ARIA combobox over a listbox. It reads and navigates; it never writes: Run goes to
 * the entity's page with `?run=<id>`, Ask hands the text to the assistant.
 */
export function CommandBar() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [scopeOff, setScopeOff] = useState(false);
  const [conversations, setConversations] = useState<ReturnType<typeof conversationTargets>>([]);
  const [latestReport, setLatestReport] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const skipRestore = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const mac = useIsMac();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const assistant = useOptionalAssistant();
  const tree = useEstateTree(open, pathname);
  const pageScope = useScope();
  const scope = scopeOff ? null : pageScope;

  const openBar = useCallback(() => {
    const el = document.activeElement;
    returnTo.current = el instanceof HTMLElement && el !== document.body ? el : trigger.current;
    skipRestore.current = false;
    setQuery("");
    setActive(0);
    setScopeOff(false);
    setOpen(true);
  }, []);

  // Ctrl or Cmd+K opens from anywhere, inputs included, and closes while open (D6).
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k")
        return;
      e.preventDefault();
      if (open) setOpen(false);
      else openBar();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openBar]);

  // The five most recent conversations, read when the bar opens (GET).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listConversations().then(
      (page) => {
        if (!cancelled) setConversations(conversationTargets(page.items));
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  // The newest weekly digest, read when the bar opens (GET): "Weekly digest" opens it.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listReports().then(
      (page) => {
        if (!cancelled) setLatestReport(page.reports[0]?.id ?? null);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  const result = useMemo(
    () =>
      search(
        query,
        {
          entities: entityTargets(tree, pageScope?.tabs ?? null).map((t) =>
            scope ? t : { ...t, inScope: false },
          ),
          pages: pageTargets(latestReport),
          reports: reportTargets(),
          conversations,
          run: runItemsFor(scope?.entity ?? null),
        },
        scope !== null,
      ),
    [query, tree, pageScope, scope, conversations, latestReport],
  );

  const options = useMemo<Option[]>(() => {
    const list: Option[] = [];
    for (const target of result.goTo)
      list.push({ id: `${listId}-g-${target.id}`, section: "goto", target });
    for (const target of result.reports)
      list.push({ id: `${listId}-r-${target.id}`, section: "reports", target });
    for (const run of result.run) list.push({ id: `${listId}-x-${run.id}`, section: "run", run });
    if (result.ask) list.push({ id: `${listId}-ask`, section: "ask", text: result.ask.text });
    return list;
  }, [result, listId]);

  const clamped = Math.min(active, Math.max(options.length - 1, 0));
  const activeOption = options[clamped];

  function choose(option: Option | undefined) {
    if (!option) return;
    if (option.section === "run" && option.run.disabledReason) return;
    skipRestore.current = true;
    setOpen(false);
    if (option.section === "ask") {
      if (assistant) assistant.askText(option.text, returnTo.current);
      return;
    }
    const to = option.section === "run" ? option.run.href : option.target.to;
    void Promise.resolve(navigate(to)).then(() => {
      if (option.section !== "run") document.getElementById("main")?.focus();
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const last = options.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive(clamped >= last ? 0 : clamped + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive(clamped <= 0 ? Math.max(last, 0) : clamped - 1);
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(Math.max(last, 0));
        break;
      case "Enter":
        e.preventDefault();
        choose(activeOption);
        break;
      case "Backspace":
        if (query === "" && scope) {
          e.preventDefault();
          setScopeOff(true);
        }
        break;
    }
  }

  const sections: { key: string; heading: string; items: Option[] }[] = [
    { key: "goto", heading: "Go to", items: options.filter((o) => o.section === "goto") },
    { key: "reports", heading: "Reports", items: options.filter((o) => o.section === "reports") },
    { key: "run", heading: "Run", items: options.filter((o) => o.section === "run") },
    { key: "ask", heading: "Ask", items: options.filter((o) => o.section === "ask") },
  ];

  return (
    <>
      <button
        ref={trigger}
        type="button"
        data-testid="command-bar-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="Control+K Meta+K"
        aria-label={FIELD_LABEL}
        title={`${FIELD_LABEL} (${mac ? "Cmd" : "Ctrl"}+K)`}
        onClick={openBar}
        className={cn(
          "flex h-9 items-center gap-2 rounded-md border bg-bg-input px-3 text-sm text-muted-foreground outline-none hover:bg-bg-hover focus-visible:ring-[3px] focus-visible:ring-ring/50",
          "w-full max-[799px]:size-9 max-[799px]:justify-center max-[799px]:p-0",
        )}
      >
        <Search aria-hidden className="size-4 flex-none" />
        <span className="min-w-0 flex-1 truncate text-left max-[799px]:sr-only">{FIELD_LABEL}</span>
        <kbd
          aria-hidden
          className="mono flex-none rounded-xs bg-bg-kbd px-1.5 text-micro max-[899px]:hidden"
        >
          {mac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={FIELD_LABEL}
          data-slot="command-bar"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            input.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            if (skipRestore.current) {
              e.preventDefault();
              return;
            }
            const back = returnTo.current;
            if (back?.isConnected) {
              e.preventDefault();
              back.focus();
            }
          }}
        >
          <div className="flex flex-none items-center gap-2 border-b px-3 py-2">
            <Search aria-hidden className="size-4 flex-none text-muted-foreground" />
            {scope ? (
              <button
                type="button"
                data-slot="scope-chip"
                aria-label={`Scope: ${scope.entity.name}. Remove`}
                onClick={() => {
                  setScopeOff(true);
                  input.current?.focus();
                }}
                className="mono inline-flex flex-none items-center gap-1 rounded-md border bg-bg-chip px-2 py-0.5 text-sm outline-none hover:bg-bg-hover focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {scope.entity.name}
                <X aria-hidden className="size-3" />
              </button>
            ) : null}
            <input
              ref={input}
              type="text"
              role="combobox"
              aria-label={FIELD_LABEL}
              aria-expanded
              aria-controls={`${listId}-list`}
              aria-autocomplete="list"
              aria-activedescendant={activeOption?.id}
              autoComplete="off"
              spellCheck={false}
              placeholder={FIELD_LABEL}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="min-w-0 flex-1 bg-transparent py-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
            />
          </div>
          <div
            id={`${listId}-list`}
            role="listbox"
            aria-label="Results"
            className="min-h-0 flex-1 overflow-y-auto p-1"
          >
            {sections.map((section) =>
              section.items.length === 0 ? null : (
                <SectionRows key={section.key} heading={section.heading}>
                  {section.items.map((option) => (
                    <OptionRow
                      key={option.id}
                      option={option}
                      active={option === activeOption}
                      onHover={() => setActive(options.indexOf(option))}
                      onChoose={() => choose(option)}
                    />
                  ))}
                </SectionRows>
              ),
            )}
          </div>
          <div role="status" className="sr-only">
            {options.length === 0 ? "No results" : `${options.length} results`}
          </div>
          <div
            aria-hidden
            className="flex flex-none items-center gap-3 border-t px-3 py-1.5 text-xs text-muted-foreground"
          >
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="size-3" /> open
            </span>
            <span>Up and down to move</span>
            <span className="ml-auto">Esc to close</span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SectionRows({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <>
      <div
        role="presentation"
        className="px-2 pt-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase"
      >
        {heading}
      </div>
      {children}
    </>
  );
}

function OptionRow({
  option,
  active,
  onHover,
  onChoose,
}: {
  option: Option;
  active: boolean;
  onHover: () => void;
  onChoose: () => void;
}) {
  let name: string;
  let detail: string | undefined;
  let disabled = false;
  if (option.section === "run") {
    name = option.run.label;
    detail = option.run.disabledReason ?? option.run.entityName;
    disabled = option.run.disabledReason !== null;
  } else if (option.section === "ask") {
    name = `Ask: ${option.text}`;
  } else {
    name = option.target.name;
    detail = option.target.detail ?? option.target.kind;
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox input owns the keyboard (aria-activedescendant)
    <div
      id={option.id}
      role="option"
      aria-selected={active}
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      onMouseMove={onHover}
      onClick={onChoose}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5",
        active && "bg-bg-selected",
        disabled && "cursor-default opacity-60",
      )}
    >
      <OptionIcon option={option} />
      <span className="min-w-0 flex-1">
        <span className="mono block truncate text-sm">{name}</span>
        {detail ? (
          <span className="block truncate text-xs text-muted-foreground">{detail}</span>
        ) : null}
      </span>
      {option.section === "run" ? (
        <span className="flex-none rounded-xs bg-bg-chip px-1.5 py-0.5 text-micro text-muted-foreground">
          makes a plan
        </span>
      ) : null}
    </div>
  );
}
