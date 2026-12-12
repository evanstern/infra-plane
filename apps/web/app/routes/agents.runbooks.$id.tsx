import { RunbookPage } from "~/components/runbooks/runbook-page";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut, loadSignedIn } from "~/lib/api";
import { getRunbook, getRunbookRuns } from "~/lib/runbooks";
import { runbookView } from "~/lib/views";
import type { Route } from "./+types/agents.runbooks.$id";

export const handle = { view: runbookView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Runbook - infra-plane" }];
}

// The runbook page (spec 118 D8): the parsed document, its runs, and `?run=` to pick one.
export async function clientLoader({ params, request }: Route.ClientLoaderArgs) {
  const id = params.id;
  const run = new URL(request.url).searchParams.get("run");
  return loadSignedIn(async () => {
    const [runbook, runs] = await Promise.all([getRunbook(id), getRunbookRuns(id)]);
    return { runbook, runs, run };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Runbook</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function RunbookRoute({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return (
    <RunbookPage
      key={`${loaderData.runbook.id}:${loaderData.run ?? ""}`}
      runbook={loaderData.runbook}
      runs={loaderData.runs}
      selectedRunId={loaderData.run}
    />
  );
}
