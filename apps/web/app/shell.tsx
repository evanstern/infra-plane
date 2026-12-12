import { useMemo, useState } from "react";
import { useLocation } from "react-router";
import { AssistantPanel } from "~/components/assistant/assistant-panel";
import { AssistantProvider, useAssistant } from "~/components/assistant/assistant-provider";
import { EstateTree } from "~/components/shell/estate-tree";
import { Header } from "~/components/shell/header";
import { TreeDrawer, TreeDrawerContext } from "~/components/shell/tree-drawer";
import type { AssistantMode } from "~/lib/assistant-mode";
import { sectionFor } from "~/lib/sections";
import {
  useEstateTree,
  useInboxCount,
  usePendingPlanCount,
  useProvisioningOffered,
} from "~/lib/shell-data";
import type { ThemeChoice } from "~/lib/theme";

export { ThemeToggle } from "~/components/shell/theme-toggle";

/**
 * The shell around every signed-in page (spec 032, SPEC 5): the header, then, on Estate and entity
 * pages only, the estate tree as a column from 1000 px (a drawer below it, opened by the Tree
 * button), then the main region, then the docked assistant panel (spec 033). The Ask screen fills
 * the window under the header. While the panel is docked the tree column gives way under 1600 px.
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
  return (
    <AssistantProvider initialMode={assistantMode}>
      <ShellFrame displayName={displayName} csrf={csrf} theme={theme}>
        {children}
      </ShellFrame>
    </AssistantProvider>
  );
}

function ShellFrame({
  displayName,
  csrf,
  theme,
  children,
}: {
  displayName: string;
  csrf: string | null;
  theme: ThemeChoice;
  children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const assistant = useAssistant();
  // The Ask screen and the Inbox fill the window under the header; the Inbox scrolls its columns.
  const fill =
    pathname === "/ask" || pathname.startsWith("/ask/") || sectionFor(pathname) === "inbox";
  const estate = sectionFor(pathname) === "estate";
  const tree = useEstateTree(estate, pathname);
  const newVm = useProvisioningOffered(estate);
  const planCount = usePendingPlanCount(pathname);
  const inboxCount = useInboxCount(pathname);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useMemo(() => ({ open: () => setDrawerOpen(true) }), []);
  // The column is hidden while the panel is docked and the window is under 1600 px (spec 033 D7).
  const dockedOpen = assistant.open && !assistant.narrow && assistant.mode === "docked";

  return (
    <TreeDrawerContext.Provider value={drawer}>
      <div className={fill ? "flex h-dvh flex-col" : "flex min-h-dvh flex-col"}>
        <Header
          displayName={displayName}
          csrf={csrf}
          theme={theme}
          planCount={planCount}
          inboxCount={inboxCount}
        />
        <div className="flex min-h-0 flex-1">
          {estate ? (
            <aside
              aria-label="Estate tree"
              className={`hidden w-72 flex-none border-r bg-[var(--bg-sidebar)] ${dockedOpen ? "wide:block" : "tree:block"}`}
            >
              <div className="sticky top-14 max-h-[calc(100dvh-3.5rem)] overflow-y-auto">
                {tree ? (
                  <EstateTree tree={tree} newVm={newVm} />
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
          <AssistantPanel />
        </div>
      </div>
      {estate ? (
        <TreeDrawer tree={tree} open={drawerOpen} onOpenChange={setDrawerOpen} newVm={newVm} />
      ) : null}
    </TreeDrawerContext.Provider>
  );
}
