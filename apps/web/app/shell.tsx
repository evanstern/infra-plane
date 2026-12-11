import { useMemo, useState } from "react";
import { useLocation } from "react-router";
import { AssistantProvider } from "~/components/assistant/assistant-provider";
import { EstateTree } from "~/components/shell/estate-tree";
import { Header } from "~/components/shell/header";
import { TreeDrawer, TreeDrawerContext } from "~/components/shell/tree-drawer";
import type { AssistantMode } from "~/lib/assistant-mode";
import { sectionFor } from "~/lib/sections";
import { useEstateTree, usePendingPlanCount } from "~/lib/shell-data";
import type { ThemeChoice } from "~/lib/theme";

export { ThemeToggle } from "~/components/shell/theme-toggle";

/**
 * The shell around every signed-in page (spec 032, SPEC 5): the header, then, on Estate and entity
 * pages only, the estate tree as a column from 1000 px (a drawer below it, opened by the Tree
 * button), then the main region. The Ask screen fills the window under the header.
 */
export function Shell({
  displayName,
  csrf,
  theme,
  assistantMode = "docked",
  children,
}: {
  displayName: string;
  csrf: string | null;
  theme: ThemeChoice;
  assistantMode?: AssistantMode;
  children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const fill = pathname === "/ask" || pathname.startsWith("/ask/");
  const estate = sectionFor(pathname) === "estate";
  const tree = useEstateTree(estate, pathname);
  const planCount = usePendingPlanCount(pathname);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useMemo(() => ({ open: () => setDrawerOpen(true) }), []);

  return (
    <AssistantProvider initialMode={assistantMode}>
      <TreeDrawerContext.Provider value={drawer}>
        <div className={fill ? "flex h-dvh flex-col" : "flex min-h-dvh flex-col"}>
          <Header displayName={displayName} csrf={csrf} theme={theme} planCount={planCount} />
          <div className="flex min-h-0 flex-1">
            {estate ? (
              <aside
                aria-label="Estate tree"
                className="hidden w-72 flex-none border-r bg-[var(--bg-sidebar)] tree:block"
              >
                <div className="sticky top-0 max-h-dvh overflow-y-auto">
                  {tree ? (
                    <EstateTree tree={tree} />
                  ) : (
                    <p className="p-3 text-sm text-muted-foreground">Loading...</p>
                  )}
                </div>
              </aside>
            ) : null}
            {fill ? (
              <main id="main" tabIndex={-1} className="min-h-0 flex-1 pb-12 outline-none nav:pb-0">
                {children}
              </main>
            ) : (
              <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
                <div className="mx-auto max-w-6xl p-4 pb-16 nav:pb-4">{children}</div>
              </main>
            )}
          </div>
        </div>
        {estate ? <TreeDrawer tree={tree} open={drawerOpen} onOpenChange={setDrawerOpen} /> : null}
      </TreeDrawerContext.Provider>
    </AssistantProvider>
  );
}
