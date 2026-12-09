import type { Route } from "./+types/plans";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Plans - infra-plane" }];
}

export default function PlansPage() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Plans</h1>
      <p className="mt-2 text-sm text-muted-foreground">Coming in this slice.</p>
    </section>
  );
}
