import { SignInCard } from "~/components/sign-in-card";
import { TimelineList } from "~/components/timeline-list";
import { isSignedOut, loadSignedIn, type SignedOut } from "~/lib/api";
import { loadTimeline } from "~/lib/timeline-load";
import { timelineView } from "~/lib/views";
import type { Route } from "./+types/timeline";

export const handle = { view: timelineView, assist: "timeline" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Timeline - infra-plane" }];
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
