import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { cn } from "@infra-plane/ui/lib/utils";
import {
  Boxes,
  ChevronDown,
  CircleHelp,
  Container,
  HardDrive,
  Library,
  Monitor,
  Server,
} from "lucide-react";
import { useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { mapAddress } from "~/lib/dependency-map";
import { type EntityKind, type EntityTab, visibleTabs } from "~/lib/entity-tabs";
import type { TreeFlag } from "~/lib/tree";
import { TreeButton } from "./tree-drawer";

const KIND_ICONS: Record<EntityKind, typeof Server> = {
  node: Server,
  vm: Monitor,
  stack: Container,
  service: Boxes,
  share: HardDrive,
  engine: Library,
  device: CircleHelp,
};

export interface Crumb {
  label: string;
  to: string;
}

function tabHref(base: string, tab: EntityTab): string {
  return tab.path ? `${base}/${tab.path}` : base;
}

/**
 * The entity frame (SPEC 7.2, additions 4.1): above the tabs, a breadcrumb (with the Tree button
 * before it where the tree is hidden), then the kind icon, the name in mono, the top pills and the
 * actions; below them the tab list. Each tab is a link to its own address, so Back returns to the
 * tab before. The tab list has roving focus (arrows, Home, End). Under 700 px it is replaced by a
 * menu button, "Section: <tab>". `shown` is the tab ids the entity has content for; the rest are
 * hidden. `flags` puts a compact pill on a tab. The page body is the caller's child.
 */
export function EntityFrame({
  kind,
  base,
  shown,
  breadcrumb,
  name,
  pills,
  actions,
  flags,
  mapKey,
  children,
}: {
  kind: EntityKind;
  base: string;
  shown: readonly string[];
  breadcrumb: readonly Crumb[];
  name: string;
  pills?: React.ReactNode;
  actions?: React.ReactNode;
  flags?: Readonly<Record<string, TreeFlag>>;
  /** The entity's key; with it the header offers "Open in map" (spec 132). */
  mapKey?: string;
  children?: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const listRef = useRef<HTMLUListElement>(null);
  const tabs = visibleTabs(kind, shown);
  const Icon = KIND_ICONS[kind];

  // The current tab is the one whose address is the path (the Overview is the base itself).
  const currentTab =
    tabs.find((t) => t.path !== "" && pathname.startsWith(`${base}/${t.path}`)) ??
    tabs.find((t) => t.path === "") ??
    null;

  function onKeyDown(event: React.KeyboardEvent<HTMLUListElement>) {
    const links = Array.from(listRef.current?.querySelectorAll<HTMLElement>("a") ?? []);
    const index = links.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case "ArrowRight":
        next = (index + 1) % links.length;
        break;
      case "ArrowLeft":
        next = (index - 1 + links.length) % links.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = links.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    links[next]?.focus();
  }

  return (
    <section className="space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <TreeButton />
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
              {breadcrumb.map((crumb, i) => (
                <li key={crumb.to} className="flex items-center gap-1">
                  {i > 0 ? <span aria-hidden="true">/</span> : null}
                  <Link
                    to={crumb.to}
                    className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
                  >
                    {crumb.label}
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Icon aria-hidden className="size-5 shrink-0 text-[var(--ic-neutral)]" />
          <h1 className="mono text-2xl font-semibold">{name}</h1>
          {pills}
          {mapKey ? (
            <Link
              to={mapAddress(mapKey)}
              className="text-sm text-[var(--fg-accent)] underline-offset-2 hover:underline"
            >
              Open in map
            </Link>
          ) : null}
          {actions ? <div className="ml-auto">{actions}</div> : null}
        </div>
      </div>

      {children}

      <div className="border-b">
        <nav aria-label="Tabs" className="hidden nav:block">
          <ul ref={listRef} className="flex gap-1" onKeyDown={onKeyDown}>
            {tabs.map((tab) => {
              const active = tab.id === currentTab?.id;
              const flag = flags?.[tab.id];
              return (
                <li key={tab.id}>
                  <Link
                    to={tabHref(base, tab)}
                    aria-current={active ? "page" : undefined}
                    tabIndex={active ? 0 : -1}
                    className={cn(
                      "-mb-px inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-1.5 text-sm font-medium text-muted-foreground outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      active && "border-[var(--ic-accent)] text-foreground",
                    )}
                  >
                    {tab.label}
                    {flag ? <StatusBadge family={flag.family} state={flag.state} /> : null}
                  </Link>
                </li>
              );
            })}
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
                {tabs.map((tab) => {
                  const flag = flags?.[tab.id];
                  return (
                    <DropdownMenuRadioItem key={tab.id} value={tab.id}>
                      {tab.label}
                      {flag ? <StatusBadge family={flag.family} state={flag.state} /> : null}
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </section>
  );
}
