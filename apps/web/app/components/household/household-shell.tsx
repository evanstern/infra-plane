import { Wordmark } from "@infra-plane/ui/components/ds/wordmark";
import { Button } from "@infra-plane/ui/components/ui/button";

/**
 * The minimal shell of the household status page (spec 133, SPEC 12): the app name, who is signed
 * in, and sign out. No top bar, no estate tree, no assistant, no command bar. Sign out is a form
 * post, as in the operator's user menu.
 */
export function HouseholdShell({
  displayName,
  csrf,
  children,
}: {
  displayName: string;
  csrf: string | null;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="household-shell" className="flex min-h-dvh flex-col">
      <header className="border-b bg-background">
        <a
          href="#main"
          className="sr-only rounded-md border bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
        >
          Skip to content
        </a>
        <div className="mx-auto flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <Wordmark className="text-[15px] whitespace-nowrap" />
          <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="text-muted-foreground">Signed in as {displayName}</span>
            <form method="post" action="/auth/sign-out">
              <input type="hidden" name="csrf" value={csrf ?? ""} />
              <Button type="submit" variant="outline" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-2xl flex-1 p-4 outline-none">
        {children}
      </main>
    </div>
  );
}
