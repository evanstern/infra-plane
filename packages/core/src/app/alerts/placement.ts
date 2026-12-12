// Placement of an alert (spec 059, research R3). Entity from, in order: the payload's entity
// (when it is an entity key), the `vmid` label, then `instance` or `host` labels placed through the
// same rules as the health service. An unknown entity key stays unplaced: never invented.
import { ENTITY_KEY_RE } from "@infra-plane/contracts";
import {
  DEFAULT_PLACEMENT,
  type PlacementRules,
  type PlacementWorld,
  parseHealthEntityKey,
  placeHost,
  vmKey,
} from "../health-placement.js";

export interface AlertPlacementInput {
  readonly entityHint: string | null;
  readonly labels: Readonly<Record<string, string>>;
}

const POSITIVE_INT = /^[1-9][0-9]*$/;

/** `host`, `host:9100`, `host.example.internal:9100` to candidate names, most specific first. */
const candidatesOf = (value: string): string[] => {
  const v = value.trim();
  if (v === "") return [];
  const noPort = v.replace(/:[0-9]{1,5}$/, "");
  const first = noPort.split(".")[0] ?? noPort;
  return [...new Set([v, noPort, first])].filter((s) => s !== "");
};

export const placeAlert = (
  world: PlacementWorld,
  input: AlertPlacementInput,
  rules: PlacementRules = DEFAULT_PLACEMENT,
): string | null => {
  const hint = input.entityHint?.trim() ?? "";
  if (hint !== "" && (ENTITY_KEY_RE.test(hint) || parseHealthEntityKey(hint) !== null)) {
    return hint;
  }
  const vmid = input.labels.vmid;
  if (vmid !== undefined && POSITIVE_INT.test(vmid.trim())) return vmKey(Number(vmid.trim()));
  for (const label of ["instance", "host"] as const) {
    const value = input.labels[label];
    if (value === undefined) continue;
    for (const name of candidatesOf(value)) {
      const key = placeHost(world, rules, name);
      if (key !== null) return key;
    }
  }
  return null;
};
