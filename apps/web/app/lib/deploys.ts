// The web side of deploys (spec 058): which deploy is current, what a row may offer, and the words
// the page uses. Pure helpers plus one small loader; no React. Revisions, runner ids, outcomes and
// times only: no event or record the server stored can hold a secret's value.
import type { DeployRecordView, DeploysResponse } from "@infra-plane/contracts";
import { getDeploys } from "~/lib/api";

export type { DeploysResponse };

/** The page names the key that turns Deploy on, so a setup flow or an operator can find it. */
export const DEPLOY_CONFIG_HINT =
  "No deploy runner serves this stack. Name it in the stacks of a runner in the file IP_DEPLOY_FILE points to (see docs/deploy-runners.md) to turn Deploy on.";

/** A revision as the page shows it: a long commit id is cut to 12 characters. */
export const shortRevision = (rev: string): string => (rev.length > 12 ? rev.slice(0, 12) : rev);

/** The deploy whose revision runs now: the newest that succeeded. Null when none did. */
export function currentDeploy(deploys: readonly DeployRecordView[]): DeployRecordView | null {
  return deploys.find((d) => d.outcome === "succeeded") ?? null;
}

/** True when a deploy would find nothing to do: the declared revision already runs. */
export function isUpToDate(d: Pick<DeploysResponse, "deploys" | "declaredRevision">): boolean {
  const current = currentDeploy(d.deploys);
  return current !== null && d.declaredRevision !== null && current.revision === d.declaredRevision;
}

/** What a history row offers: a rollback, or why it cannot. Null when the row offers nothing. */
export type RollbackOffer = { ok: true } | { ok: false; reason: string } | null;

export function rollbackOffer(
  d: Pick<DeploysResponse, "deploys" | "history">,
  row: DeployRecordView,
): RollbackOffer {
  if (row.outcome !== "succeeded") return null;
  const current = currentDeploy(d.deploys);
  if (current === null || current.revision === row.revision) return null;
  if (d.history === false) {
    return {
      ok: false,
      reason:
        "The declared source cannot serve an older revision (it is not a git checkout), so this cannot be rolled back from here.",
    };
  }
  return { ok: true };
}

/** "deploy" or "rollback", as the row says it. */
export const kindWord = (d: Pick<DeployRecordView, "kind">): string =>
  d.kind === "rollback" ? "rollback" : "deploy";

/** The Deploy button's accessible name and text for a stack. */
export const DEPLOY_LABEL = "Deploy";

/** One stack's deploy read, or null when it fails: the page then offers nothing and says nothing. */
export async function loadDeploysOrNull(
  host: string,
  stack: string,
): Promise<DeploysResponse | null> {
  try {
    return await getDeploys(host, stack);
  } catch {
    return null;
  }
}
