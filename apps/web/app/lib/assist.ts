// The web side of assist profiles (spec 042, ADR-0025): which profile a route declares, the ids
// the view sends as context, and the panel's view of a profile (GET /api/assist/profiles/:id).
//
// A route declares its profile in `handle.assist`; the panel reads the deepest match that has one,
// and a route with none is `base`. Context is ids only: the server reads the facts again.
import {
  ASSIST_PROFILE_IDS,
  type AssistProfileId,
  type AssistProfileView,
  assistContextSchemas,
  assistProfileViewSchema,
  TIMELINE_KINDS,
} from "@infra-plane/contracts";
import { useEffect, useState } from "react";
import { request } from "./api";

/**
 * The base set's operation ids, as the core declares them (`ASSIST_BASE_TOOLS`). The web app does
 * not import the core; the panel uses this only to split "Tools here" into the view's tools and
 * the base set.
 */
export const BASE_TOOL_IDS: readonly string[] = [
  "list_timeline",
  "get_vm",
  "show",
  "ui.navigate",
  "docs_search",
  "docs_read",
  "knowledge_search",
  "knowledge_fetch",
];

/** The names the Ask screen shows for where a question was asked. `base` is not a place. */
export const PROFILE_NAMES: Record<AssistProfileId, string> = {
  base: "This page",
  inbox: "Inbox",
  "inbox.item": "Inbox item",
  "estate.vm": "VM",
  "estate.engines": "Context engines",
  "estate.engine": "Context engine",
  "estate.changes": "Changes",
  "estate.drift": "Drift report",
  secrets: "Secrets",
  "estate.map": "Dependency map",
  "estate.report.backups": "Backups report",
  "plans.plan": "Plan",
  timeline: "Timeline",
};

const isProfileId = (v: unknown): v is AssistProfileId =>
  typeof v === "string" && (ASSIST_PROFILE_IDS as readonly string[]).includes(v);

/** The deepest matched route's profile id, `base` when none declares one. */
export function assistIdFromMatches(matches: readonly { handle?: unknown }[]): AssistProfileId {
  for (let i = matches.length - 1; i >= 0; i--) {
    const h = matches[i]?.handle;
    const id = typeof h === "object" && h !== null ? (h as { assist?: unknown }).assist : undefined;
    if (isProfileId(id)) return id;
  }
  return "base";
}

export interface ContextInput {
  profileId: AssistProfileId;
  params: Readonly<Record<string, string | undefined>>;
  search: string;
  /** The id of the Inbox item the page has selected, when the operator or the assistant did. */
  selectedItemId: string | null;
}

/**
 * The ids the view sends. Each is checked against the profile's strict schema; ids that do not
 * pass (a malformed address) turn the whole question into a `base` one, never a refused turn.
 */
export function buildAssistContext(input: ContextInput): {
  profileId: AssistProfileId;
  context: Record<string, unknown>;
} {
  const { profileId, params, search, selectedItemId } = input;
  let raw: Record<string, unknown> = {};
  switch (profileId) {
    case "inbox":
      if (selectedItemId) raw = { itemId: selectedItemId };
      break;
    case "inbox.item":
      raw = { itemId: params.item };
      break;
    case "estate.vm":
      raw = { vmid: Number(params.vmid) };
      break;
    case "estate.engine":
      raw = { engine: params.engine };
      break;
    case "estate.changes": {
      // The key of the entity whose Changes tab this is, from the route's own params.
      const entity = params.vmid
        ? `vm:${params.vmid}`
        : params.stack
          ? `stack:${params.stack}`
          : params.service
            ? `service:${params.service}`
            : params.node
              ? `node:${params.node}`
              : params.engine
                ? `engine:${params.engine}`
                : null;
      if (entity) raw = { entity };
      break;
    }
    case "estate.map": {
      const entity = new URLSearchParams(search).get("entity");
      if (entity) raw = { entity };
      break;
    }
    case "estate.report.backups":
      if (params.key) raw = { key: params.key };
      break;
    case "plans.plan":
      raw = { planId: params.id };
      break;
    case "timeline": {
      const q = new URLSearchParams(search);
      const entity = q.get("entity");
      const kinds = q
        .getAll("kind")
        .flatMap((k) => k.split(","))
        .filter((k) => (TIMELINE_KINDS as readonly string[]).includes(k));
      if (entity) raw.entity = entity;
      if (kinds.length > 0) raw.kinds = [...new Set(kinds)].slice(0, 8);
      break;
    }
    default:
      break;
  }
  const checked = assistContextSchemas[profileId].safeParse(raw);
  if (checked.success) return { profileId, context: checked.data as Record<string, unknown> };
  // An entity or kind the server would refuse is dropped first; then the view itself.
  if (
    profileId === "timeline" ||
    profileId === "estate.report.backups" ||
    profileId === "estate.map"
  ) {
    const bare = assistContextSchemas[profileId].safeParse({});
    if (bare.success) return { profileId, context: {} };
  }
  return { profileId: "base", context: {} };
}

const profileViews = new Map<AssistProfileId, Promise<AssistProfileView>>();

/** The panel's view of a profile, read once per page session. A failed read is tried again. */
export function loadAssistProfile(id: AssistProfileId): Promise<AssistProfileView> {
  const known = profileViews.get(id);
  if (known) return known;
  const p = request(
    `/api/assist/profiles/${encodeURIComponent(id)}`,
    null,
    assistProfileViewSchema,
  );
  profileViews.set(id, p);
  p.catch(() => profileViews.delete(id));
  return p;
}

/** Forgets the cached profile views. For tests. */
export function resetAssistProfiles(): void {
  profileViews.clear();
}

export type ProfileState =
  | { status: "loading"; profile: null }
  | { status: "ready"; profile: AssistProfileView }
  | { status: "error"; profile: null };

export function useAssistProfile(id: AssistProfileId): ProfileState {
  const [state, setState] = useState<{ id: AssistProfileId; value: ProfileState } | null>(null);
  useEffect(() => {
    let live = true;
    loadAssistProfile(id).then(
      (profile) => live && setState({ id, value: { status: "ready", profile } }),
      () => live && setState({ id, value: { status: "error", profile: null } }),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return state?.id === id ? state.value : { status: "loading", profile: null };
}

/** One suggested prompt in the panel, with the mark of the strongest effect of its turn. */
export interface PanelSuggestion {
  text: string;
  effect: AssistProfileView["suggestions"][number]["effect"];
}

/** Plain prompts (a view with no profile) are reads. */
export const plainSuggestions = (texts: readonly string[]): PanelSuggestion[] =>
  texts.map((text) => ({ text, effect: "read" }));

/**
 * The panel's suggestions: the profile's own, with their marks, where the route has a profile;
 * otherwise (a view with no profile, or the profile not loaded yet) the interim prompts of
 * `suggestionsFor`, which are reads.
 */
export function suggestionsForProfile(
  profileId: AssistProfileId,
  profile: AssistProfileView | null,
  interim: readonly string[],
  /** The entity's name: replaces `{subject}` in a profile's prompts (spec 070 D7). */
  subject: string | null = null,
): PanelSuggestion[] {
  if (profileId !== "base" && profile?.id === profileId && profile.suggestions.length > 0) {
    const named = (prompt: string) => (subject ? prompt.replaceAll("{subject}", subject) : prompt);
    return profile.suggestions
      .filter((s) => subject !== null || !s.prompt.includes("{subject}"))
      .map((s) => ({ text: named(s.prompt), effect: s.effect }));
  }
  return plainSuggestions(interim);
}
