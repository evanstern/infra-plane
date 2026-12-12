// A profile's tool set for one turn (spec 042 decision 3): the profile's tools first, then the
// view's other intents, the base set, and last its writes; resolved by port features and trimmed
// to the 15-tool budget in that order. `plan_change` is offered only where `writes` names plan
// kinds, and record operations only from `writes`.
import { ASSIST_TOOL_LIMIT, type AssistProfileView, type PlanAction } from "@infra-plane/contracts";
import { PLAN_CHANGE_OPERATION_ID } from "../operations/plans.js";
import type { OperationRegistry } from "../operations/registry.js";
import { type PortFeatures, resolveToolSet } from "../operations/tool-sets.js";
import type { AnyOperation } from "../operations/types.js";
import { uiOperationId } from "../operations/ui.js";
import { ASSIST_BASE_TOOLS, type AssistProfile } from "./profiles.js";

/** The ordered, de-duplicated operation ids a profile names, before features and the cap. */
export const profileToolIds = (profile: AssistProfile): string[] => {
  const intentTools = profile.intents.filter((i) => i !== "navigate").map(uiOperationId);
  const writes = [
    ...profile.writes.records,
    ...(profile.writes.planKinds.length > 0 ? [PLAN_CHANGE_OPERATION_ID] : []),
  ];
  return [...new Set([...profile.tools, ...intentTools, ...ASSIST_BASE_TOOLS, ...writes])];
};

export interface ProfileToolSet {
  /** Every tool the profile has here, in order: what the context bar counts. */
  readonly all: readonly AnyOperation[];
  /** The first `limit` of `all`: what the turn offers the model. */
  readonly operations: readonly AnyOperation[];
}

export const resolveProfileToolSet = (
  registry: OperationRegistry,
  profile: AssistProfile,
  features: PortFeatures,
  limit: number = ASSIST_TOOL_LIMIT,
  /** Pass-through tools offered this turn (spec 078): after the profile's own tools, inside the limit. */
  extOperations: readonly AnyOperation[] = [],
): ProfileToolSet => {
  const all = [
    ...resolveToolSet(
      registry,
      { id: `assist.${profile.id}`, operations: profileToolIds(profile) },
      features,
    ),
    ...extOperations,
  ];
  return { all, operations: all.slice(0, limit) };
};

/** True when a `plan_change` action is one the profile's view may propose. */
export const planKindAllowed = (profile: AssistProfile, action: unknown): boolean =>
  typeof action === "string" && (profile.writes.planKinds as readonly string[]).includes(action);

/** The panel's view of a profile: GET /api/assist/profiles/:id. */
export const assistProfileView = (
  registry: OperationRegistry,
  profile: AssistProfile,
  features: PortFeatures,
  extOperations: readonly AnyOperation[] = [],
): AssistProfileView => {
  const { all, operations } = resolveProfileToolSet(
    registry,
    profile,
    features,
    ASSIST_TOOL_LIMIT,
    extOperations,
  );
  const inTurn = new Set(operations.map((o) => o.id));
  const planKinds: PlanAction[] = all.some((o) => o.id === PLAN_CHANGE_OPERATION_ID)
    ? [...profile.writes.planKinds]
    : [];
  return {
    id: profile.id,
    name: profile.name,
    tools: all.map((o) => ({
      id: o.id,
      title: o.title ?? o.id,
      effect: o.effect,
      ...(o.mark === undefined ? {} : { mark: o.mark }),
      inTurn: inTurn.has(o.id),
      ...(o.ext ? { server: o.ext.server } : {}),
    })),
    planKinds,
    count: all.length,
    limit: ASSIST_TOOL_LIMIT,
    preamble: profile.preamble,
    ...(profile.limit !== undefined ? { limitSentence: profile.limit } : {}),
    suggestions: profile.suggestions.map((s) => ({ prompt: s.prompt, effect: s.effect })),
    intents: [...profile.intents],
  };
};
