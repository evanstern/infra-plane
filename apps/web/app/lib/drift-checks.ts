// The web side of scheduled drift checks (spec 073): the loaders the Drift report and the stack's
// Changes tab share, and the words the page uses. Pure helpers plus small loaders; no React. Only
// resource addresses, actions, attribute names and redacted, size-capped diffs ever arrive here:
// no check the server stored holds a secret's value.
import type {
  ConfigDrift,
  DriftCheckView,
  IacWorkspaceFinding,
  ReconcileView,
} from "@infra-plane/contracts";
import { getDriftCheck, getDriftChecks, getReconcile, getSchedules } from "~/lib/api";

/** Where the setup docs for each half live, named on the page so a setup flow can find them. */
export const IAC_CONFIG_HINT =
  "No IaC workspace is configured. Name one in the workspaces of the file IP_IAC_FILE points to (see docs/iac-runners.md).";
export const NO_CHECK_HINT =
  'No drift check has run yet. Add a schedule of kind "Drift check" on Automation and press Run now (see docs/drift-checks.md).';

/** A run as the report shows it: the stored check and the schedule that started it, when known. */
export interface LoadedCheck {
  readonly check: DriftCheckView;
  /** The schedule whose run produced it; null for a check started another way. */
  readonly scheduleId: string | null;
}

/** The latest check in full, and the schedule that ran it. Null when the read fails or none ran. */
export async function loadLatestCheck(lastCheckId: string | null): Promise<LoadedCheck | null> {
  if (lastCheckId === null) return null;
  try {
    const check = await getDriftCheck(lastCheckId);
    if (check === null) return null;
    let scheduleId: string | null = null;
    if (check.scheduleRunId !== null) {
      const list = await getSchedules().catch(() => null);
      scheduleId = list?.schedules.find((s) => s.lastRun?.id === check.scheduleRunId)?.id ?? null;
    }
    return { check, scheduleId };
  } catch {
    return null;
  }
}

/** Where the link to a check's run opens: the schedule on Automation, or the schedules list. */
export const runHref = (scheduleId: string | null): string =>
  scheduleId === null ? "/agents#schedules-heading" : `/agents#schedule-${scheduleId}`;

/** One stack's config result in a check, or null when the check does not list the stack. */
export function configOf(check: DriftCheckView | null, key: string): ConfigDrift | null {
  return check?.stacks.find((s) => s.key === key)?.config ?? null;
}

/** The Drift pill state for a config result: only a check that ran and found nothing is in sync. */
export function configPillState(c: ConfigDrift): "in-sync" | "drifted" | "unknown" {
  if (c.state === "drifted") return "drifted";
  if (c.state === "in-sync") return "in-sync";
  return "unknown";
}

/** The word that goes next to a config pill: why a stack was not checked or failed. */
export function configDetail(c: ConfigDrift): string | undefined {
  if (c.state === "not-checked") return "not checked";
  if (c.state === "failed") return "check failed";
  return undefined;
}

/** The Drift pill for a workspace: failed is "unknown" (the plan said nothing about its state). */
export function workspacePillState(w: IacWorkspaceFinding): "in-sync" | "drifted" | "unknown" {
  if (w.state === "drifted") return "drifted";
  if (w.state === "in-sync") return "in-sync";
  return "unknown";
}

/** One resource of a workspace in a line: `addr: action (attribute, attribute)`. */
export function resourceLine(r: IacWorkspaceFinding["resources"][number]): string {
  const names = r.attributes.length === 0 ? "" : ` (${r.attributes.join(", ")})`;
  return `${r.addr}: ${r.action}${names}`;
}

/** What the stack's Changes tab shows of the latest config check. */
export interface ConfigCheckView {
  readonly checkId: string;
  readonly finishedAt: string;
  readonly config: ConfigDrift;
}

/** The latest succeeded check's config result for one stack; null when no check lists it. */
export async function loadConfigCheckOrNull(
  host: string,
  stack: string,
): Promise<ConfigCheckView | null> {
  try {
    const list = await getDriftChecks(5);
    const latest = list.checks.find((c) => c.outcome === "succeeded");
    if (!latest) return null;
    const check = await getDriftCheck(latest.id);
    const config = configOf(check, `${host}/${stack}`);
    if (!check || !config) return null;
    return { checkId: check.id, finishedAt: check.finishedAt, config };
  } catch {
    return null;
  }
}

/** The stack's reconcile view, or null when drift checks are not configured or the read fails. */
export async function loadReconcileOrNull(
  host: string,
  stack: string,
): Promise<ReconcileView | null> {
  try {
    return await getReconcile(host, stack);
  } catch {
    return null;
  }
}

/** Says where the effective value comes from, in one sentence. */
export function reconcileSourceSentence(v: ReconcileView): string {
  if (v.source === "setting") {
    return v.effective
      ? "On because an operator switched it on here. This setting wins over configuration."
      : "Off because an operator switched it off here. This setting wins over configuration.";
  }
  if (v.source === "config") {
    return "On by configuration (the reconcile list of the file IP_IAC_FILE points to). Switch it here to override.";
  }
  return "Off. Neither the app nor configuration has switched it on.";
}
