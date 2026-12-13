// Wiki configuration operations (spec 121), after host access (spec 064): wiki_list reads the
// effective wikis (the bundled app-docs and the configured ones) with each one's origin, notes,
// version and problems, and is offered to agents. wiki_set and wiki_remove change only
// infra-plane's own `wiki` records (never a folder), are `record` operations an operator
// confirms, and stay out of every agent set (OPERATOR_ONLY_OPERATIONS). A write declares a preview
// and an inverse; a stale version is `wiki.conflict`.
import {
  wikiNameSchema,
  wikiPutRequestSchema,
  wikiVersionRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { GateError, isGateError } from "../../domain/plan.js";
import { defineOperation } from "./registry.js";
import {
  type OperationContext,
  type OperationServices,
  type RecordPreview,
  refusalOf,
} from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const CONFIGURED = { port: "wikiConfig", feature: "configured" } as const;
const WRITABLE = { port: "wikiConfig", feature: "write" } as const;
const name = wikiNameSchema.describe("The wiki's name: kebab-case, not app-docs.");

const serviceOf = (services: OperationServices) => {
  if (!services.wikiConfig) throw new GateError("unsupported", "Wikis are not configured.");
  return services.wikiConfig;
};

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** The one `wiki` record a write would touch, read as it is now. Read-only. */
const wikiPreview = async (
  { services }: OperationContext,
  id: string,
  summary: string,
  mustExist: boolean,
): Promise<RecordPreview> => {
  const wiki = await gated(() => serviceOf(services).get(id));
  if (mustExist && !wiki) {
    throw refusalOf(new GateError("wiki.not_found", "That wiki is not configured."));
  }
  return {
    summary,
    reasonRequired: false,
    records: [{ kind: "wiki", id, label: id, state: wiki?.status ?? "new" }],
  };
};

export const wikiList = defineOperation({
  id: "wiki_list",
  description:
    "Lists the wikis the docs tools read: the bundled app-docs and the configured ones, each " +
    "with where it comes from (bundled, the wikis file or the app), its folder, how its version " +
    "is set, the notes it lists, the version citations carry, whether it is enabled, and the " +
    "problems found in it. A wiki whose folder cannot be read is listed with its problem.",
  input: z.object({}),
  effect: "read",
  requires: CONFIGURED,
  hints: READ_ONLY,
  run: ({ services }) => gated(async () => ({ ...(await serviceOf(services).list()) })),
});

export const wikiSet = defineOperation({
  id: "wiki_set",
  description:
    "Creates or changes the app's settings for one configured wiki (a record write; the " +
    "operator confirms it). Send the fields the app should override: label, adapter (folder), " +
    "path (the folder inside the container), version ({basis: fixed, value} or {basis: mtime}) " +
    "and enabled. For a wiki from the wikis file the rest come from the file; a new wiki needs " +
    "all of them. `expectedVersion` is the version that was read, or null to create. Refused " +
    "when it is stale (wiki.conflict). Undo drops the app's settings (wiki_remove).",
  input: wikiPutRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ wiki: a.name }) },
  preview: (ctx, a) => wikiPreview(ctx, a.name, `Set the wiki ${a.name}`, false),
  inverse: { operation: "wiki_remove", input: (a) => ({ name: a.name }) },
  run: ({ services, actor }, { name: n, expectedVersion, ...fields }) =>
    gated(async () => ({ ...(await serviceOf(services).set(actor, n, fields, expectedVersion)) })),
});

export const wikiRemove = defineOperation({
  id: "wiki_remove",
  description:
    "Drops the app's settings for one wiki (a record write). A wiki from the wikis file falls " +
    "back to the file's entry; a wiki that exists only in the app is removed from the docs " +
    "tools on the next turn. The folder itself is never touched. Undo puts the dropped " +
    "settings back.",
  input: wikiVersionRequestSchema.extend({ name }),
  effect: "record",
  requires: WRITABLE,
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ wiki: a.name }) },
  preview: (ctx, a) =>
    wikiPreview(ctx, a.name, `Drop the app's settings for the wiki ${a.name}`, true),
  inverse: {
    operation: "wiki_set",
    input: (a, r) => ({
      name: a.name,
      expectedVersion: null,
      ...((r as { removed?: Record<string, unknown> }).removed ?? {}),
    }),
  },
  run: ({ services, actor }, a) =>
    gated(async () => {
      const r = await serviceOf(services).remove(actor, a.name, a.expectedVersion);
      return { name: a.name, removed: r.removed, wiki: r.wiki };
    }),
});

export const wikiOperations = [wikiList, wikiSet, wikiRemove];
