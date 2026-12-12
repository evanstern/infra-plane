// Incidents wiring (spec 066, ADR-0045): the incident service over the record store, the Inbox, the
// configured model and the knowledge store postmortems are filed in. The core sees only
// `KnowledgeStorePort` and `LlmProviderPort` (ADR-0005). `IP_INCIDENT_KNOWLEDGE_STORE` picks the
// store; unset, it is the one `IP_KNOWLEDGE_STORE` configures (the demo's fake store included).
import {
  type AuditService,
  createIncidentDraftJob,
  createIncidentService,
  type InboxService,
  type IncidentService,
  type JobKind,
  type KnowledgeStorePort,
  type LlmProviderPort,
  operationRegistry,
  type RecordStorePort,
} from "@infra-plane/core";
import { createAkashicKnowledgeStore } from "@infra-plane/knowledge-akashic";
import { createFakeKnowledgeStore } from "@infra-plane/knowledge-fake";
import type { Config } from "./config.js";

export interface IncidentStoreChoice {
  readonly store: KnowledgeStorePort | undefined;
  /** Why filing is unavailable, in words, when `store` is undefined. */
  readonly unavailable: string;
}

/** The knowledge store of incidents: its own, the shared one, or none. */
export const chooseIncidentStore = (
  config: Pick<Config, "incident" | "akashic">,
  shared: KnowledgeStorePort | undefined,
): IncidentStoreChoice => {
  const none = "No knowledge store is configured; the draft stays in infra-plane.";
  switch (config.incident.store) {
    case null:
      return { store: shared, unavailable: none };
    case "none":
      return {
        store: undefined,
        unavailable:
          "Filing is turned off (IP_INCIDENT_KNOWLEDGE_STORE=none); the draft stays in infra-plane.",
      };
    case "fake":
      return { store: createFakeKnowledgeStore({ name: "incident-fake" }), unavailable: none };
    case "akashic":
      return {
        store: config.akashic
          ? createAkashicKnowledgeStore({
              url: config.akashic.url,
              ...(config.akashic.token === undefined ? {} : { token: config.akashic.token }),
            })
          : undefined,
        unavailable: none,
      };
  }
};

export interface IncidentWiringDeps {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly audit: AuditService;
  readonly inbox: InboxService;
  readonly llm: LlmProviderPort | null;
  /** The shared knowledge store (spec 072), when one is configured. */
  readonly knowledgeStore?: KnowledgeStorePort | undefined;
}

export interface BuiltIncidents {
  readonly service: IncidentService;
  /** The `incident.draft` job kind the scheduler offers. */
  readonly job: JobKind;
}

export const buildIncidents = (config: Config, d: IncidentWiringDeps): BuiltIncidents => {
  const choice = chooseIncidentStore(config, d.knowledgeStore);
  const service = createIncidentService({
    store: d.store,
    operations: operationRegistry,
    clock: d.clock,
    audit: d.audit,
    inbox: d.inbox,
    llm: d.llm,
    knowledge: () => choice.store,
    knowledgeUnavailable: choice.unavailable,
    suggestAfterMs: config.incident.suggestAfterMinutes * 60_000,
  });
  return { service, job: createIncidentDraftJob(service) };
};
