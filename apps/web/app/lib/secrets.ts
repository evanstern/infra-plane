// The web side of the secret inventory (spec 057): the words a row is shown in, the tab loader and
// the stack and service entity keys. Pure helpers plus small loaders; no React. Names, sources, ages
// and states only: nothing here can hold a secret's value.
import {
  SECRET_NAME_DISPLAY_MAX,
  type SecretFinding,
  type SecretInventory,
  type SecretRow,
} from "@infra-plane/contracts";
import { getSecrets } from "~/lib/api";
import { stackAddress } from "~/lib/runtime";

/** A secret's name, cut to the display cap with an ellipsis; the full name goes in a title. */
export function displayName(name: string): string {
  return name.length > SECRET_NAME_DISPLAY_MAX
    ? `${name.slice(0, SECRET_NAME_DISPLAY_MAX - 1)}…`
    : name;
}

/** One sentence for a finding. */
export function findingSentence(f: SecretFinding): string {
  switch (f) {
    case "inline-value":
      return "A value is written in a compose file; move it to the secrets manager";
  }
}

/** The rule's cadence, "every 90 days", or "no rule". */
export function ruleText(row: Pick<SecretRow, "rule">): string {
  return row.rule ? `every ${row.rule.rotateEveryDays} days` : "no rule";
}

/** "12 days", or "unknown" when the entry carries no time. */
export function ageText(ageDays: number | null): string {
  if (ageDays === null) return "unknown";
  return ageDays === 1 ? "1 day" : `${ageDays} days`;
}

/** The stacks a row is referenced by, `host/stack`, once each in order of first use. */
export function referencedStacks(row: Pick<SecretRow, "refs">): { host: string; stack: string }[] {
  const seen = new Set<string>();
  const out: { host: string; stack: string }[] = [];
  for (const r of row.refs) {
    const k = `${r.host}/${r.stack}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ host: r.host, stack: r.stack });
  }
  return out;
}

/** Where a referenced stack opens. */
export const secretStackAddress = (host: string, stack: string): string =>
  stackAddress(host, stack);

/** True when the inventory has something for an entity tab: the tab is hidden otherwise. */
export const hasSecretRows = (inv: SecretInventory | null): boolean =>
  inv !== null && inv.rows.length > 0;

/**
 * One entity's rows for a layout or tab loader (`host/stack` or a catalog service name). A failed
 * read, and an entity with no rows, leave the tab hidden.
 */
export async function loadSecretsOrNull(entity: string): Promise<SecretInventory | null> {
  try {
    return await getSecrets(entity);
  } catch {
    return null;
  }
}

/** The tab's own read: the entity's rows and the sources. Fixed to its entity by the route. */
export const loadSecretsTab = (entity: string): Promise<SecretInventory> => getSecrets(entity);
