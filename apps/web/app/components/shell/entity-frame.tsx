import { Boxes, CircleHelp, Container, HardDrive, Library, Monitor, Server } from "lucide-react";
import { Link } from "react-router";
import { mapAddress } from "~/lib/dependency-map";
import type { EntityKind } from "~/lib/entity-tabs";
import type { TreeFlag } from "~/lib/tree";
import { EntityTabBar } from "./entity-tab-bar";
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

/**
 * The entity frame (SPEC 7.2, additions 4.1): above the tabs, a breadcrumb (with the Tree button
 * before it where the tree is hidden), then the kind icon, the name in mono, the top pills and the
 * actions; below them the tab list. Each tab is a link to its own address, so Back returns to the
 * tab before. The tab row is `EntityTabBar` (spec 156): the most used tabs, a More menu, a dot where
 * a flag needs attention. `shown` is the tab ids the entity has content for; the rest are
 * hidden. `flags` puts a dot on a tab. The page body is the caller's child.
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
  const Icon = KIND_ICONS[kind];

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

      <EntityTabBar kind={kind} base={base} shown={shown} flags={flags} />
    </section>
  );
}
