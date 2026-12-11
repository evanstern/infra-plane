import { cn } from "@infra-plane/ui/lib/utils";
import { NavLink } from "react-router";
import { type EntityKind, visibleTabs } from "~/lib/entity-tabs";

/**
 * The entity's tabs as links, one address each (`<base>/<tab>`; the Overview is `<base>`). A
 * plain list for now; the entity frame (phase 2) replaces it with roving focus and a narrow menu.
 * `shown` is the tab ids the entity's loader found content for.
 */
export function EntityTabList({
  kind,
  base,
  shown,
}: {
  kind: EntityKind;
  base: string;
  shown: readonly string[];
}) {
  const tabs = visibleTabs(kind, shown);
  return (
    <nav aria-label="Tabs" className="border-b">
      <ul className="flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <NavLink
              to={tab.path ? `${base}/${tab.path}` : base}
              end
              className={({ isActive }) =>
                cn(
                  "inline-block rounded-t-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                  isActive && "bg-accent text-accent-foreground",
                )
              }
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
