import { useNavigate } from "react-router";
import { ServiceForm } from "~/components/service-form";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut, loadSignedIn } from "~/lib/api";
import { serviceAddress } from "~/lib/services";
import { estateView } from "~/lib/views";
import type { Route } from "./+types/estate.services.new";

export const handle = { view: estateView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Add a service - infra-plane" }];
}

// "Add a service" (spec 046 US3): the same record write as editing, with no stored version.
export async function clientLoader() {
  return loadSignedIn(async () => ({ ok: true as const }));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function NewServicePage({ loaderData }: Route.ComponentProps) {
  const navigate = useNavigate();
  if (isSignedOut(loaderData)) return <SignInCard />;
  return (
    <section className="max-w-2xl space-y-4">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Add a service</h1>
      <ServiceForm
        initial={null}
        onCancel={() => navigate("/estate")}
        onSaved={(entry) => navigate(serviceAddress(entry.name))}
      />
    </section>
  );
}
