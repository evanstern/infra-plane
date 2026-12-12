// Host hygiene helpers for the Health tab and the report (spec 048 D6). Pure; no React.
import type { HygieneEntityView } from "@infra-plane/contracts";
import { getHygieneEntity } from "~/lib/api";

/** The Hygiene family pill for a host's state (spec 048 D5): the table gives icon, label and hue. */
export const hygienePill = <S extends string>(state: S): { family: "Hygiene"; state: S } => ({
  family: "Hygiene",
  state,
});

/** The words for an error word a collection failed with. */
export const HOST_ERROR_TEXT: Readonly<Record<string, string>> = {
  unreachable: "the host could not be reached",
  unauthorized: "the host refused the login",
  "host-key-mismatch": "the host key did not match",
  timeout: "the host did not answer in time",
  unsupported: "the host is not supported",
};

/** True when the Health tab has hygiene to show: configured, and a collection was attempted. */
export function hasHygieneContent(view: HygieneEntityView | null): boolean {
  return view?.configured === true && (view.facts !== null || view.lastAttempt !== null);
}

/** The host's hygiene for a layout loader. A failed read is null: the tab simply stays hidden. */
export async function loadHygieneOrNull(key: string): Promise<HygieneEntityView | null> {
  try {
    return await getHygieneEntity(key);
  } catch {
    return null;
  }
}

/** An entity key as the page address of its host. */
export function hostHref(entity: string): string {
  const at = entity.indexOf(":");
  const kind = entity.slice(0, at);
  const rest = entity.slice(at + 1);
  return kind === "vm" ? `/estate/vms/${rest}` : `/estate/nodes/${encodeURIComponent(rest)}`;
}
