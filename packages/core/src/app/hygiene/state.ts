// Hygiene state derivation (spec 048 D5). Pure: the caller passes the clock.
import { type HostFacts, HYGIENE_STALE_DAYS, type HygieneState } from "@infra-plane/contracts";

export const HYGIENE_STALE_MS = HYGIENE_STALE_DAYS * 86_400_000;

/**
 * A host shows its worst state: security updates, then reboot required, then updates pending, then
 * up to date. With no facts, or facts older than three days, it shows unknown.
 *
 * "Up to date" is claimed only when both the updates and the reboot flag were read. A host whose
 * updates could not be read (an unsupported package manager) and whose reboot flag is unknown is
 * unknown; so is one whose reboot flag could not be read and shows no pending updates.
 */
export const deriveHygieneState = (
  facts: Pick<HostFacts, "collectedAt" | "updates" | "reboot"> | null,
  now: Date,
): HygieneState => {
  if (facts === null) return "unknown";
  const at = Date.parse(facts.collectedAt);
  if (Number.isNaN(at) || now.getTime() - at > HYGIENE_STALE_MS) return "unknown";
  if (facts.updates && facts.updates.security > 0) return "security";
  if (facts.reboot?.required) return "reboot";
  if (facts.updates && facts.updates.pending > 0) return "updates";
  return facts.updates && facts.reboot ? "current" : "unknown";
};
