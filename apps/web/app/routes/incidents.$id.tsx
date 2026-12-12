// The incident page (spec 066 D7): `/incidents/:id`. There is no list page: an incident is reached
// from its Inbox item, the Timeline group and the notifications that link to it.
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";
import { IncidentPage } from "~/components/incidents/incident-view";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  getIncident,
  getPostmortem,
  isSignedOut,
  loadSignedIn,
  type SignedOut,
} from "~/lib/api";
import { incidentView } from "~/lib/views";
import type { Route } from "./+types/incidents.$id";

export const handle = { view: incidentView, assist: "timeline" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Incident - infra-plane" }];
}

const MISSING = { missing: true } as const;

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    try {
      const incident = await getIncident(params.id);
      const postmortem = incident.hasDraft ? await getPostmortem(incident.id) : null;
      return { incident, postmortem };
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.code === "incident.not_found")) {
        return MISSING;
      }
      throw e;
    }
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function IncidentRoute({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  if ("missing" in loaderData) {
    return (
      <section className="grid gap-3">
        <p>That incident was not found.</p>
        <p>
          <Link
            to="/timeline?kind=incident"
            className="inline-flex items-center gap-1 text-sm text-fg-accent underline-offset-2 hover:underline"
          >
            <ArrowLeft aria-hidden className="size-4" />
            Incidents on the Timeline
          </Link>
        </p>
      </section>
    );
  }
  return <Loaded data={loaderData} />;
}

function Loaded({
  data,
}: {
  data: Exclude<Route.ComponentProps["loaderData"], SignedOut | { missing: true }>;
}) {
  const csrf = useCsrf();
  return (
    <IncidentPage
      initial={data.incident}
      initialPostmortem={data.postmortem}
      csrf={csrf}
      nowMs={Date.now()}
    />
  );
}
