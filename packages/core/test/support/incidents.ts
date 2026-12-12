// Pieces of the incident tests (spec 066): the alert service, the incident service, a stub Inbox,
// a recording audit and a settable clock over one in-memory store.
import { createAlertService } from "../../src/app/alerts/service.js";
import type { AlertGroupRecord } from "../../src/app/alerts/types.js";
import {
  createIncidentService,
  type IncidentServiceOptions,
} from "../../src/app/incidents/service.js";
import { operationRegistry } from "../../src/app/operations/index.js";
import type { Actor } from "../../src/domain/audit.js";
import { GateError } from "../../src/domain/plan.js";
import type { KnowledgeStorePort } from "../../src/ports/knowledge-store.js";
import type { LlmProviderPort } from "../../src/ports/llm-provider.js";
import { createMiniStore } from "./mini-store.js";
import { stubFormat } from "./stub-alerts.js";

export const T0 = Date.parse("2026-12-11T10:00:00.000Z");
export const MIN = 60_000;
export const operator: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };
export const agent: Actor = { kind: "agent", keyId: "k1" };
export const system: Actor = { kind: "system" };

/** A check item the stub Inbox knows, as a kind other than alert.group. */
export const CHECK_ITEM = "check.down:uptime:site";

export interface IncidentSetupOptions {
  readonly llm?: LlmProviderPort | null;
  readonly knowledge?: KnowledgeStorePort | undefined;
  readonly suggestAfterMs?: number;
  readonly startDraft?: IncidentServiceOptions["startDraft"];
}

export const setupIncidents = (over: IncidentSetupOptions = {}) => {
  let t = T0;
  const clock = () => new Date(t);
  const store = createMiniStore();
  const audits: { tool: string; target: unknown; actor: Actor; reason?: string | null }[] = [];
  const alerts = createAlertService({
    store,
    clock,
    senders: [
      { name: "uptime", format: stubFormat, token: "secret-token-example", staleAfterMs: null },
    ],
    delivery: { setTimer: () => ({}), clearTimer: () => undefined },
    newId: (() => {
      let n = 0;
      return () => `g${++n}`;
    })(),
  });
  const incidents = createIncidentService({
    store,
    operations: operationRegistry,
    clock,
    audit: {
      record: async (input) => {
        audits.push({
          tool: input.tool,
          target: input.target,
          actor: input.actor,
          reason: input.reason ?? null,
        });
        return input as never;
      },
    },
    inbox: {
      item: async (id: string) => {
        if (id !== CHECK_ITEM) throw new GateError("not-found", `no such inbox item: ${id}`);
        return {
          item: {
            id,
            entity: { kind: "vm", id: "101", name: "web", href: "/estate/vms/101" },
            title: "Check site is down",
          },
          disposition: null,
        } as never;
      },
    },
    llm: over.llm ?? null,
    knowledge: () => over.knowledge,
    suggestAfterMs: over.suggestAfterMs ?? 15 * MIN,
    ...(over.startDraft ? { startDraft: over.startDraft } : {}),
  });
  alerts.onGroupOpened((g) => incidents.joinGroup(g));
  const post = (list: object[]) => alerts.ingest("uptime", { alerts: list });
  const disk = {
    id: "disk-full",
    name: "Disk almost full",
    severity: "critical",
    entity: "vm:101",
  };
  const groups = async () =>
    (await store.query<AlertGroupRecord>("alert-group", {}, { limit: 100 })).items;
  return {
    store,
    alerts,
    incidents,
    audits,
    post,
    disk,
    groups,
    advance: (ms: number) => {
      t += ms;
    },
    now: () => new Date(t),
  };
};

/** Declares an incident from the first alert group the disk alert opens. */
export const declareFromDisk = async (
  s: ReturnType<typeof setupIncidents>,
  title = "Disk full",
) => {
  await s.post([s.disk]);
  const [g] = await s.groups();
  const view = await s.incidents.declare(operator, {
    title,
    severity: "critical",
    from: `alert.group:${g?.id}`,
  });
  return { view, groupId: g?.id as string };
};
