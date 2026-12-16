import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { cn } from "@infra-plane/ui/lib/utils";
import { ChevronDown } from "lucide-react";
import { useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { type EntityKind, type EntityTab, splitTabs } from "~/lib/entity-tabs";
import { attentionHue, type TreeFlag } from "~/lib/tree";

function tabHref(base: string, tab: EntityTab): string {
  return tab.path ? `${base}/${tab.path}` : base;
}

/** A small dot, not a pill: drawn only for a flag that needs attention (spec 156). */
function AttentionDot({ hue }: { hue: "danger" | "action" | null }) {
  if (!hue) return null;
  return (
    <span
      data-slot="attention-dot"
      title="needs attention"
      className={cn(
        "inline-block size-[7px] shrink-0 rounded-full",
        hue === "danger" ? "bg-[var(--ic-danger)]" : "bg-[var(--ic-accent)]",
      )}
    >
      <span className="sr-only">needs attention</span>
    </span>
  );
}

const TAB_CLASS =
  "-mb-px inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-1.5 text-sm font-medium text-muted-foreground outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-[3px] focus-visible:ring-ring/50";
const ACTIVE_CLASS = "border-[var(--ic-accent)] text-foreground";

/**
 * The tab row of an entity page (spec 156, SPEC 7.2): the kind's most used tabs, then a More menu
 * for the rest, with a dot on a tab whose flag needs attention. Each tab is a link to its own
 * address, so Back and deep links work, including a tab under More. Roving focus (arrows, Home,
 * End) covers the tab links and the More button. Under 700 px one "Section: <tab>" menu lists the
 * primary tabs, a separator, then the More tabs.
 */
export function EntityTabBar({
  kind,
  base,
  shown,
  flags,
}: {
  kind: EntityKind;
  base: string;
  shown: readonly string[];
  flags?: Readonly<Record<string, TreeFlag>>;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const listRef = useRef<HTMLUListElement>(null);
  const { primary, more } = splitTabs(kind, shown);
  const tabs = [...primary, ...more];

  // The current tab is the one whose address is the path (the Overview is the base itself).
  const currentTab =
    tabs.find((t) => t.path !== "" && pathname.startsWith(`${base}/${t.path}`)) ??
    tabs.find((t) => t.path === "") ??
    null;
  const moreCurrent = more.find((t) => t.id === currentTab?.id) ?? null;
  const moreHues = more.map((t) => attentionHue(flags?.[t.id]));
  const moreHue = moreHues.includes("danger")
    ? "danger"
    : moreHues.includes("action")
      ? "action"
      : null;

  function onKeyDown(event: React.KeyboardEvent<HTMLUListElement>) {
    // The More menu's own keys (arrows inside the open menu) are not ours.
    if ((event.target as HTMLElement).closest("[role='menu']")) return;
    const stops = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("a, button[data-slot='more-button']") ?? [],
    );
    const index = stops.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
        next = (index + 1) % stops.length;
        break;
      case "ArrowLeft":
        next = (index - 1 + stops.length) % stops.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = stops.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    stops[next]?.focus();
  }

  return (
    <div className="border-b">
      <nav aria-label="Tabs" className="hidden nav:block">
        <ul ref={listRef} className="flex gap-1" onKeyDown={onKeyDown}>
          {primary.map((tab) => {
            const active = tab.id === currentTab?.id;
            return (
              <li key={tab.id}>
                <Link
                  to={tabHref(base, tab)}
                  aria-current={active ? "page" : undefined}
                  tabIndex={active ? 0 : -1}
                  className={cn(TAB_CLASS, active && ACTIVE_CLASS)}
                >
                  {tab.label}
                  <AttentionDot hue={attentionHue(flags?.[tab.id])} />
                </Link>
              </li>
            );
          })}
          {more.length > 0 ? (
            <li>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-slot="more-button"
                    aria-current={moreCurrent ? "page" : undefined}
                    tabIndex={moreCurrent ? 0 : -1}
                    className={cn(TAB_CLASS, moreCurrent && ACTIVE_CLASS)}
                  >
                    {moreCurrent ? `More: ${moreCurrent.label}` : "More"}
                    <AttentionDot hue={moreHue} />
                    <ChevronDown aria-hidden className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {more.map((tab) => (
                    <DropdownMenuItem key={tab.id} asChild>
                      <Link
                        to={tabHref(base, tab)}
                        aria-current={tab.id === currentTab?.id ? "page" : undefined}
                      >
                        {tab.label}
                        <AttentionDot hue={attentionHue(flags?.[tab.id])} />
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ) : null}
        </ul>
      </nav>
      <div className="pb-2 nav:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm">
              Section: {currentTab?.label ?? ""}
              <ChevronDown aria-hidden className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={currentTab?.id}
              onValueChange={(id) => {
                const tab = tabs.find((t) => t.id === id);
                if (tab) navigate(tabHref(base, tab));
              }}
            >
              {primary.map((tab) => (
                <DropdownMenuRadioItem key={tab.id} value={tab.id}>
                  {tab.label}
                  <AttentionDot hue={attentionHue(flags?.[tab.id])} />
                </DropdownMenuRadioItem>
              ))}
              {more.length > 0 ? <DropdownMenuSeparator /> : null}
              {more.map((tab) => (
                <DropdownMenuRadioItem key={tab.id} value={tab.id}>
                  {tab.label}
                  <AttentionDot hue={attentionHue(flags?.[tab.id])} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
