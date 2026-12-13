import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  redirect,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteLoaderData,
} from "react-router";
import { HouseholdShell } from "~/components/household/household-shell";
import { SignInCard } from "~/components/sign-in-card";
import { webContext } from "~/context";
import type { Route } from "./+types/root";
import "./app.css";
import { readAssistantModeCookie } from "./lib/assistant-mode";
import { isHouseholdAddress, STATUS_ADDRESS } from "./lib/household";
import { readThemeCookie, serverTheme, themeInitScript } from "./lib/theme";
import { Shell } from "./shell";

export function links() {
  return [{ rel: "icon", type: "image/svg+xml", href: "/brand/favicon.svg" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const web = context.get(webContext);
  const [operator, csrf] = await Promise.all([web.identity(), web.csrfToken()]);
  // A household-only person is sent to the status page before any route loader reads data they
  // may not see (ADR-0126). Sign-in and sign-out addresses stay reachable.
  if (operator && web.householdOnly && !isHouseholdAddress(new URL(request.url).pathname)) {
    if (await web.householdOnly()) throw redirect(STATUS_ADDRESS);
  }
  return {
    operator: operator ? { displayName: operator.displayName } : null,
    csrf,
    timeZone: web.timeZone ?? "UTC",
    theme: readThemeCookie(request.headers.get("cookie")),
    assistantMode: readAssistantModeCookie(request.headers.get("cookie")),
  };
}

export function Layout({ children }: { children: React.ReactNode }) {
  // React renders data-theme only for an explicit choice. For "system" the inline script alone sets it.
  const data = useRouteLoaderData<typeof loader>("root");
  return (
    // The inline script sets data-theme before paint, so React must not reset it on hydration.
    <html lang="en" data-theme={serverTheme(data?.theme ?? "system")} suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant script that React text escaping would break */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App({ loaderData }: Route.ComponentProps) {
  if (!loaderData.operator) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <SignInCard />
      </main>
    );
  }
  return <SignedIn displayName={loaderData.operator.displayName} data={loaderData} />;
}

function SignedIn({
  displayName,
  data,
}: {
  displayName: string;
  data: Route.ComponentProps["loaderData"];
}) {
  const { pathname } = useLocation();
  const onStatus = pathname === STATUS_ADDRESS;
  if (onStatus) {
    // The status page has its own minimal shell: no top bar, no tree, no assistant.
    return (
      <HouseholdShell displayName={displayName} csrf={data.csrf}>
        <Outlet />
      </HouseholdShell>
    );
  }
  return (
    <Shell
      displayName={displayName}
      csrf={data.csrf}
      theme={data.theme}
      assistantMode={data.assistantMode}
    >
      <Outlet />
    </Shell>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "Unknown error";
  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted-foreground">{message}</p>
    </main>
  );
}
