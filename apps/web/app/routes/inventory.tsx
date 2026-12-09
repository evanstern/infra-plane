import type { Route } from "./+types/inventory";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Inventory - infra-plane" }];
}

export default function InventoryPage() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Inventory</h1>
      <p className="mt-2 text-sm text-muted-foreground">Coming in this slice.</p>
    </section>
  );
}
