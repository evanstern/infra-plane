import { Wordmark } from "@infra-plane/ui/components/ds/wordmark";
import { Link, useLocation } from "react-router";
import { AssistantButton } from "~/components/assistant/assistant-button";
import { CommandBar } from "~/components/command-bar/command-bar";
import { landingPath, sectionFor } from "~/lib/sections";
import type { ThemeChoice } from "~/lib/theme";
import { AssistantSlot, CommandBarSlot } from "./slots";
import { ThemeToggle } from "./theme-toggle";
import { BottomTabs, TopBar } from "./top-bar";
import { UserMenu } from "./user-menu";

/**
 * The one header (SPEC 5.1), left to right: skip link (first focusable), wordmark, command bar
 * slot, top bar, Assistant slot, theme toggle, user menu. The command bar slot holds the command bar
 * (TASK-100); the Assistant slot holds the Assistant button (TASK-99). Under 700 px the section links move to the bottom tab bar.
 * `planCount` and `inboxCount` are null when the count did not load: the link then shows no number.
 */
export function Header({
  displayName,
  csrf,
  theme,
  planCount,
  inboxCount,
}: {
  displayName: string;
  csrf: string | null;
  theme: ThemeChoice;
  planCount: number | null;
  inboxCount: number | null;
}) {
  const { pathname } = useLocation();
  const current = sectionFor(pathname);
  const counts = { inbox: inboxCount, plans: planCount };
  return (
    <>
      <header className="sticky top-0 z-30 h-14 flex-none border-b bg-background">
        <a
          href="#main"
          className="sr-only rounded-md border bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        >
          Skip to content
        </a>
        <div className="flex h-full items-center gap-3 px-4">
          <Link
            to={landingPath()}
            className="shrink-0 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Wordmark className="text-[15px] whitespace-nowrap" />
          </Link>
          <CommandBarSlot>
            <CommandBar />
          </CommandBarSlot>
          <TopBar current={current} counts={counts} />
          <div className="ml-auto flex items-center gap-1">
            <AssistantSlot>
              <AssistantButton />
            </AssistantSlot>
            <ThemeToggle initial={theme} />
            <UserMenu displayName={displayName} csrf={csrf} />
          </div>
        </div>
      </header>
      <BottomTabs current={current} counts={counts} />
    </>
  );
}
