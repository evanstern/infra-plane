import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from "react-router";
import { Wordmark } from "~/components/ds/wordmark";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { webContext } from "~/context";
import type { Route } from "./+types/root";
import "./app.css";
import { readThemeCookie, serverTheme, themeInitScript } from "./lib/theme";
import { Shell } from "./shell";

export function links() {
  return [{ rel: "icon", type: "image/svg+xml", href: "/brand/favicon.svg" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const web = context.get(webContext);
  const [operator, csrf] = await Promise.all([web.identity(), web.csrfToken()]);
  return {
    operator: operator ? { displayName: operator.displayName } : null,
    csrf,
    theme: readThemeCookie(request.headers.get("cookie")),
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
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>
              <Wordmark className="text-[22px]" />
            </CardTitle>
            <CardDescription>Sign in to manage your infrastructure.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild className="w-full">
              <a href="/auth/sign-in">Sign in</a>
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }
  return (
    <Shell
      displayName={loaderData.operator.displayName}
      csrf={loaderData.csrf}
      theme={loaderData.theme}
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
