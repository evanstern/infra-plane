import { Button } from "@infra-plane/ui/components/ui/button";
import { useEffect } from "react";
import { useRevalidator } from "react-router";
import { HouseholdStatus } from "~/components/household/household-status";
import { SignInCard } from "~/components/sign-in-card";
import { getHouseholdStatus, isSignedOut, loadSignedIn } from "~/lib/api";
import { STATUS_REFRESH_MS } from "~/lib/household";
import type { Route } from "./+types/status";

// The household status page (spec 133): its own address, in the minimal shell the root picks for
// this path. It reads one endpoint and says nothing but plain states and the operator's own words.
export function meta(_: Route.MetaArgs) {
  return [{ title: "Status - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getHouseholdStatus());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-base text-muted-foreground">Loading...</p>;
}

export default function StatusPage({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  // Left open on a tablet, the page keeps itself current.
  useEffect(() => {
    const t = setInterval(() => void revalidator.revalidate(), STATUS_REFRESH_MS);
    return () => clearInterval(t);
  }, [revalidator]);
  if (isSignedOut(loaderData)) return <SignInCard />;
  return (
    <div className="space-y-4">
      <HouseholdStatus status={loaderData} />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void revalidator.revalidate()}
      >
        Refresh
      </Button>
    </div>
  );
}
