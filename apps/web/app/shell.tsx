import { NavLink } from "react-router";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

const links = [
  { to: "/", label: "Inventory", end: true },
  { to: "/plans", label: "Plans", end: false },
  { to: "/audit", label: "Audit", end: false },
  { to: "/agent-keys", label: "Agent keys", end: false },
] as const;

export function Shell({
  displayName,
  csrf,
  children,
}: {
  displayName: string;
  csrf: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          <span className="font-semibold">infra-plane</span>
          <nav aria-label="Main" className="flex flex-1 items-center gap-1">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                    isActive && "bg-accent text-accent-foreground",
                  )
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
          <span className="text-sm text-muted-foreground">{displayName}</span>
          <form method="post" action="/auth/sign-out">
            <input type="hidden" name="csrf" value={csrf ?? ""} />
            <Button type="submit" variant="outline" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4">{children}</main>
    </div>
  );
}
