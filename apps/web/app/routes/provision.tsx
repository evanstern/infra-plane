import { useSearchParams } from "react-router";
import { ProvisionForm } from "~/components/provisioning/provision-form";
import { SignInCard } from "~/components/sign-in-card";
import { getProvisioningProfiles, isSignedOut, loadSignedIn } from "~/lib/api";
import { provisionView } from "~/lib/views";
import type { Route } from "./+types/provision";

export const handle = { view: provisionView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "New VM - infra-plane" }];
}

// The New VM form (spec 076): reached from a node page and the estate tree; it is not a top bar
// section. The profiles and the hypervisor's options are read when the page opens.
export async function clientLoader() {
  return loadSignedIn(() => getProvisioningProfiles());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">New VM</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function ProvisionPage({ loaderData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { profiles } = loaderData;
  return (
    <section className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">New VM</h1>
      <p className="text-sm text-muted-foreground">
        A new VM is an IaC change. Preview shows the file, the cloud-init and the plan; opening it
        makes a draft pull request after you confirm. Merging is yours, and an apply plan runs the
        change after you approve it.
      </p>
      {profiles.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No provisioning profile is configured. Add one to the IaC file; see docs/provisioning.md.
        </p>
      ) : (
        <ProvisionForm profiles={profiles} node={params.get("node")} />
      )}
    </section>
  );
}
