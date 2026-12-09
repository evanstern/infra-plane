import type { Route } from "./+types/audit";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Audit - infra-plane" }];
}

export default function AuditPage() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Audit</h1>
      <p className="mt-2 text-sm text-muted-foreground">Coming in this slice.</p>
    </section>
  );
}
