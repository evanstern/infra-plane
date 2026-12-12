// Context is ids, never facts (spec 042 decision 5, ADR-0025 decision 6). The browser sends the
// ids of what the operator is looking at; the server validates them against the profile's strict
// schema, then reads each one again through the operations' own services and hands the facts to
// the turn as live chunks. A read that fails adds nothing: the model is never given a guess.
import type { AssistProfileId } from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { redact } from "../../domain/redact.js";
import type { OperationRegistry } from "../operations/registry.js";
import { confirmedAtOf, type OperationServices } from "../operations/types.js";
import { capToolOutput, type ToolChunk } from "../qa-tools.js";
import type { AssistProfile } from "./profiles.js";

export type ContextCheck =
  | { readonly ok: true; readonly context: Record<string, unknown> }
  | { readonly ok: false; readonly message: string };

/** The context against the profile's strict schema; absent context is `{}` when that is valid. */
export const checkAssistContext = (profile: AssistProfile, context: unknown): ContextCheck => {
  const parsed = profile.context.safeParse(context ?? {});
  if (parsed.success) return { ok: true, context: parsed.data as Record<string, unknown> };
  const why = parsed.error.issues
    .map((i) => `${i.path.join(".") || "context"}: ${i.message}`)
    .join("; ");
  return { ok: false, message: `the context does not fit ${profile.id}: ${why}`.slice(0, 300) };
};

interface ContextRead {
  readonly operation: string;
  readonly input: unknown;
}

const TIMELINE_CONTEXT_LIMIT = 20;

/** The reads that turn a profile's ids into facts. Ids not in the context add no read. */
const READS: Record<AssistProfileId, (c: Record<string, unknown>) => ContextRead[]> = {
  base: () => [],
  inbox: (c) => (c.itemId ? [{ operation: "inbox_item", input: { itemId: c.itemId } }] : []),
  "inbox.item": (c) => [{ operation: "inbox_item", input: { itemId: c.itemId } }],
  "estate.vm": (c) => [{ operation: "get_vm", input: { vmid: c.vmid } }],
  // No operation reads an engine yet; the preamble tells the model it is on the page (spec 082 D14).
  "estate.engines": () => [],
  "estate.engine": () => [],
  "estate.changes": (c) => [
    {
      operation: "list_timeline",
      input: { entity: c.entity, limit: TIMELINE_CONTEXT_LIMIT },
    },
  ],
  "estate.drift": () => [{ operation: "get_drift", input: {} }],
  secrets: () => [{ operation: "list_secrets", input: {} }],
  "estate.map": (c) =>
    c.entity ? [{ operation: "get_dependencies", input: { entity: c.entity } }] : [],
  "estate.report.backups": (c) =>
    c.key ? [{ operation: "get_backup_subject", input: { key: c.key } }] : [],
  "plans.plan": (c) => [{ operation: "get_plan", input: { planId: c.planId } }],
  timeline: (c) =>
    c.entity || c.kinds
      ? [
          {
            operation: "list_timeline",
            input: {
              ...(c.entity ? { entity: c.entity } : {}),
              ...(c.kinds ? { kinds: c.kinds } : {}),
              limit: TIMELINE_CONTEXT_LIMIT,
            },
          },
        ]
      : [],
};

/**
 * Live chunks for the ids of a validated context, read now through the operations' services. Not
 * an operation call: nothing is audited, shown or stored as a step.
 */
export const readContextChunks = async (
  profile: AssistProfile,
  context: Record<string, unknown>,
  registry: OperationRegistry,
  services: OperationServices,
  actor: Actor,
  clock: () => Date,
): Promise<ToolChunk[]> => {
  const chunks: ToolChunk[] = [];
  for (const [n, read] of READS[profile.id](context).entries()) {
    const op = registry.get(read.operation);
    if (!op) continue;
    const startedAt = clock();
    try {
      const parsed = op.input.safeParse(read.input);
      if (!parsed.success) continue;
      const result = (await op.run({ services, actor }, parsed.data)) as Record<string, unknown>;
      const target = op.evidence?.target(parsed.data) ?? null;
      const asOfRaw = op.evidence?.asOf?.(result) ?? confirmedAtOf(result);
      const asOf =
        asOfRaw !== null && Number.isFinite(Date.parse(asOfRaw))
          ? new Date(asOfRaw).toISOString()
          : startedAt.toISOString();
      const callId = `context-${n + 1}`;
      chunks.push({
        callId,
        source: `live:${op.id}`,
        itemId: `${op.id}/${callId}`,
        title: target ? `${op.id} · ${target}` : op.id,
        ref: { locator: `tool:${op.id}`, version: asOf, url: null },
        updatedAt: asOf,
        kind: "live",
        text: capToolOutput(redact(result)),
      });
    } catch {
      // Gone or unreadable: the turn goes on without it.
    }
  }
  return chunks;
};
