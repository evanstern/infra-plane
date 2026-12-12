// The evidence body of secret.rotation-overdue (spec 057): the secret's rule, age and the stacks that
// reference it. The item id carries the row key (`secret.rotation-overdue:<row key>`); the row
// comes from the inventory read. Names, ages and rules only; no value exists to show.
import { useEffect, useState } from "react";
import { SecretsTable } from "~/components/secrets/secrets-sections";
import { getSecrets, type InboxItem, type SecretInventory } from "~/lib/api";

export function SecretBody({ item }: { item: InboxItem }) {
  const key = item.id.slice(item.kind.length + 1);
  const [inventory, setInventory] = useState<SecretInventory | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getSecrets().then(
      (inv) => {
        if (!cancelled) setInventory(inv);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The secret could not be read.</p>;
  }
  if (inventory === null) return <p className="text-sm text-muted-foreground">Loading...</p>;
  const row = inventory.rows.find((r) => r.key === key);
  if (!row) {
    return (
      <p className="text-sm text-muted-foreground">
        The secret is no longer in the inventory, so there is nothing more to show.
      </p>
    );
  }
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">The secret</h3>
      <SecretsTable rows={[row]} label="The secret" />
    </section>
  );
}
