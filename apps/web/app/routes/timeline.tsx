import { SignInCard } from "~/components/sign-in-card";
import { TimelineList } from "~/components/timeline-list";
import { ApiError, isSignedOut, listTimeline, loadSignedIn, type SignedOut } from "~/lib/api";
import { filtersFromParams, requestFromFilters } from "~/lib/timeline-filters";
import type { Route } from "./+types/timeline";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Timeline - infra-plane" }];
}

export type TimelineLoad =
  | { page: Awaited<ReturnType<typeof listTimeline>>; error: null }
  | { page: null; error: string };

/** A refused filter (400) is shown on the page, not thrown to the error boundary. */
export async function loadTimeline(search: string, entity?: string): Promise<TimelineLoad> {
  const filters = filtersFromParams(new URLSearchParams(search));
  try {
    return {
      page: await listTimeline(requestFromFilters(filters, Date.now(), entity)),
      error: null,
    };
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return { page: null, error: e.message };
    throw e;
  }
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadTimeline(new URL(request.url).search));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Timeline</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function TimelinePage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <TimelineView loaderData={loaderData} />;
}

function TimelineView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Timeline</h1>
      <TimelineList initial={loaderData.page} error={loaderData.error} />
    </section>
  );
}
