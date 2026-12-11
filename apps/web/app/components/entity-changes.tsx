import { SignInCard } from "~/components/sign-in-card";
import { TimelineList } from "~/components/timeline-list";
import { isSignedOut, type SignedOut } from "~/lib/api";
import type { TimelineLoad } from "~/lib/timeline-load";

/** The Changes tab body: the timeline fixed to one entity (spec 043, SPEC 7.2). */
export function EntityChanges({
  loaderData,
  entity,
}: {
  loaderData: TimelineLoad | SignedOut;
  entity: string;
}) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <TimelineList initial={loaderData.page} error={loaderData.error} entity={entity} />;
}
