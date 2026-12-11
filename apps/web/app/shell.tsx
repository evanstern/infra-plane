import { Wordmark } from "@infra-plane/ui/components/ds/wordmark";
import { Button } from "@infra-plane/ui/components/ui/button";
import { cn } from "@infra-plane/ui/lib/utils";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { NavLink, useLocation } from "react-router";
import { applyThemeChoice, nextThemeChoice, type ThemeChoice } from "~/lib/theme";

const links = [
  { to: "/estate", label: "Inventory", end: true },
  { to: "/estate/reports/backups", label: "Backups", end: false },
  { to: "/ask", label: "Ask", end: false },
  { to: "/conversations", label: "Conversations", end: false },
  { to: "/plans", label: "Plans", end: false },
  { to: "/audit", label: "Audit", end: false },
  { to: "/agent-keys", label: "Agent keys", end: false },
] as const;

const themeIcons = { system: Monitor, light: Sun, dark: Moon } as const;

/** Cycles system, light, dark. The choice persists; "system" follows the operating system. */
export function ThemeToggle({ initial }: { initial: ThemeChoice }) {
  const [choice, setChoice] = useState<ThemeChoice>(initial);
  const next = nextThemeChoice(choice);
  const Icon = themeIcons[choice];
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-testid="theme-toggle"
      aria-label={`Theme: ${choice}. Switch to ${next}.`}
      title={`Theme: ${choice}`}
      onClick={() => {
        applyThemeChoice(next);
        setChoice(next);
      }}
    >
      <Icon aria-hidden className="size-4" />
    </Button>
  );
}

export function Shell({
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
  // The Ask screen fills the window under the header: rail, conversation and a docked prompt.
  const { pathname } = useLocation();
  const fill = pathname === "/ask" || pathname.startsWith("/ask/");
  return (
    <div className={fill ? "flex h-dvh flex-col" : "min-h-screen"}>
      <header className="flex-none border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-6">
          <Wordmark className="shrink-0 text-[15px] whitespace-nowrap" />
          <nav aria-label="Main" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  cn(
                    "shrink-0 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                    isActive && "bg-accent text-accent-foreground",
                  )
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
          <ThemeToggle initial={theme} />
          <span className="text-sm text-muted-foreground max-sm:sr-only">{displayName}</span>
          <form method="post" action="/auth/sign-out">
            <input type="hidden" name="csrf" value={csrf ?? ""} />
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      {fill ? (
        <main className="min-h-0 flex-1">{children}</main>
      ) : (
        <main className="mx-auto max-w-6xl p-4">{children}</main>
      )}
    </div>
  );
}
