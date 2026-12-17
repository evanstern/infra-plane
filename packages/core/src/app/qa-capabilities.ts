// Spec 094 (TASK-118): what the app can do on this view, as a live chunk built from what the turn
// actually offered, so a claim about capabilities rests on the tools and not on a note.
import { PLAN_ACTIONS } from "../domain/plan.js";
import { type AssistProfile, profilesAllowingPlanKind } from "./assist/profiles.js";
import { PLAN_CHANGE_OPERATION_ID } from "./operations/plans.js";
import type { AnyOperation } from "./operations/types.js";
import { ACTION_LABEL } from "./plan-display.js";
import type { ToolChunk } from "./qa-tools.js";

/** Most characters the chunk's text holds. */
export const CAPABILITIES_MAX_CHARS = 1500;
/** Source name and item id of the chunk. */
export const CAPABILITIES_SOURCE = "live:capabilities";
export const CAPABILITIES_TITLE = "What the app can do on this view";

const firstSentence = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = flat.search(/[.!?](\s|$)/);
  const one = end === -1 ? flat : flat.slice(0, end + 1);
  return one.length > 100 ? `${one.slice(0, 99)}…` : one;
};

const labelOf = (kind: string): string => (ACTION_LABEL as Record<string, string>)[kind] ?? "";

export interface CapabilitiesInput {
  /** The view's profile; absent on a turn with none. */
  readonly profile?: AssistProfile | undefined;
  /** The operations the tool phase offered. */
  readonly operations: readonly AnyOperation[];
  /** Override of the plan kinds `plan_change` may propose; default: the profile's, else all. */
  readonly planKinds?: readonly string[] | undefined;
  readonly clock: () => Date;
}

const compose = (
  view: string,
  planLines: readonly string[],
  recordLines: readonly string[],
  proposeLines: readonly string[],
  elsewhere: string | null,
  reads: readonly string[],
): string =>
  [
    `On ${view} the app offers the following in this turn.`,
    ...(planLines.length > 0
      ? ["Plan kinds plan_change may propose here:", ...planLines.map((l) => `- ${l}`)]
      : []),
    ...(recordLines.length > 0
      ? [
          "Record writes offered (each asks the operator first):",
          ...recordLines.map((l) => `- ${l}`),
        ]
      : []),
    ...(proposeLines.length > 0
      ? [
          "Proposals offered (filed for the operator to accept or drop later; nothing takes effect until they do):",
          ...proposeLines.map((l) => `- ${l}`),
        ]
      : []),
    ...(elsewhere ? [elsewhere] : []),
    ...(reads.length > 0 ? [`Read tools offered: ${reads.join(", ")}.`] : []),
  ].join("\n");

/** The capabilities chunk, or null when the turn offered no operations (tool calling off). */
export const buildCapabilitiesChunk = (input: CapabilitiesInput): ToolChunk | null => {
  const { profile, operations } = input;
  if (operations.length === 0) return null;
  const view = profile ? `the ${profile.name} view` : "this page";
  const offersPlans = operations.some((o) => o.id === PLAN_CHANGE_OPERATION_ID);
  const kinds: readonly string[] = offersPlans
    ? (input.planKinds ?? (profile ? profile.writes.planKinds : PLAN_ACTIONS))
    : [];
  const planLines = kinds.map((k) => {
    const label = labelOf(k);
    return label ? `${k} (${label} a VM or target)` : k;
  });
  const recordLines = operations
    .filter((o) => o.effect === "record" && o.ext === undefined && o.direct !== true)
    .map((o) => `${o.id}: ${firstSentence(o.description)}`);
  // A direct record (spec 179) files a proposal the operator decides later: no confirmation first.
  const proposeLines = operations
    .filter((o) => o.effect === "record" && o.ext === undefined && o.direct === true)
    .map((o) => `${o.id}: ${firstSentence(o.description)}`);
  const reads = operations
    .filter((o) => o.effect === "read" && o.ext === undefined)
    .map((o) => o.id);

  let elsewhere: string | null = null;
  if (offersPlans && profile) {
    const have = new Set<string>(kinds);
    const parts = (PLAN_ACTIONS as readonly string[])
      .filter((k) => !have.has(k))
      .flatMap((k) => {
        const pages = profilesAllowingPlanKind(k);
        return pages.length > 0 ? [`${k}: ${pages.join(", ")}`] : [];
      });
    if (parts.length > 0)
      elsewhere = `Plan kinds not listed here may be offered on other pages: ${parts.join("; ")}.`;
  }

  // Over the cap: read-tool ids go first, then the text is cut.
  let text = compose(view, planLines, recordLines, proposeLines, elsewhere, reads);
  if (text.length > CAPABILITIES_MAX_CHARS)
    text = compose(view, planLines, recordLines, proposeLines, elsewhere, []);
  if (text.length > CAPABILITIES_MAX_CHARS) text = `${text.slice(0, CAPABILITIES_MAX_CHARS - 1)}…`;

  const at = input.clock().toISOString();
  return {
    callId: "capabilities",
    source: CAPABILITIES_SOURCE,
    itemId: "capabilities",
    title: CAPABILITIES_TITLE,
    ref: { locator: "tool:capabilities", version: at, url: null },
    updatedAt: at,
    kind: "live",
    text,
  };
};
