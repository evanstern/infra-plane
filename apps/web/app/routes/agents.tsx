import { SchedulesSection } from "~/components/schedules/schedules-section";
import { SignInCard } from "~/components/sign-in-card";
import { getSchedules, isSignedOut, loadSignedIn, type SignedOut } from "~/lib/api";
import { agentsSchedulesView } from "~/lib/views";
import type { Route } from "./+types/agents";

export const handle = { view: agentsSchedulesView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Agents - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(getSchedules);
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Agents</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function AgentsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <AgentsView list={loaderData} />;
}

function AgentsView({ list }: { list: Exclude<Route.ComponentProps["loaderData"], SignedOut> }) {
  return (
    <section className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Agents</h1>
        <p className="text-sm text-fg-muted">
          Agent runs arrive with the agent runtime. Until then this page holds the schedules
          infra-plane runs.
        </p>
      </div>
      <SchedulesSection initial={list} />
    </section>
  );
}
