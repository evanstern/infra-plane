// Configured agent runtimes as records (spec 052 D4). Adding one records its adapter kind, base URL
// and the NAME of the environment variable or secret that holds its own API key (never the key),
// and issues an ADR-0013 agent key for it with the agent tool set (ADR-0022). The key's secret is
// returned once. Adapters are built lazily from the record by a factory per kind, so the core never
// names an adapter package.
import {
  AGENT_RUNTIME_KINDS,
  DEFAULT_RUNTIME_ROLE,
  RUNTIME_ROLES,
  type RuntimeRole,
  secretNameSchema,
} from "@infra-plane/contracts";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import type { AgentRuntimeCapabilities, AgentRuntimePort } from "../../ports/agent-runtime.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { AgentKeyService } from "../agent-keys.js";
import { tierOfToolSet } from "../authz/tier.js";
import { DEFAULT_AGENT_TOOL_SET, INVESTIGATOR_TOOL_SET } from "../operations/tool-sets.js";

export interface AgentRuntimeRecord extends StoredRecord {
  readonly name: string;
  readonly kind: string;
  /** What the runtime's key may do (spec 053 D1); absent in records made before roles: general. */
  readonly role?: RuntimeRole;
  readonly baseUrl: string | null;
  /** The environment variable or secret that holds the runtime's own API key; never the key. */
  readonly apiKeyEnv: string | null;
  readonly keyId: string;
  readonly keyPrefix: string;
  /** Subject of the operator (or "system" for a configured runtime) that added it. */
  readonly createdBy: string;
  readonly revokedAt: string | null;
}

export interface AgentRuntimeFactoryInput {
  readonly record: AgentRuntimeRecord;
  /** The runtime's API key, read by name at build time; undefined when none is configured. */
  readonly apiKey: string | undefined;
}
export type AgentRuntimeFactory = (input: AgentRuntimeFactoryInput) => AgentRuntimePort;

export interface AddAgentRuntimeInput {
  readonly name: string;
  readonly kind: string;
  readonly baseUrl?: string | undefined;
  readonly apiKeyEnv?: string | undefined;
  /** Default `general`. */
  readonly role?: string | undefined;
}

/** A runtime's role; a record without one is `general`. */
export const roleOf = (r: Pick<AgentRuntimeRecord, "role">): RuntimeRole =>
  r.role ?? DEFAULT_RUNTIME_ROLE;

/** The tool set id a role's key carries. */
export const toolSetForRole = (role: RuntimeRole): string =>
  role === "investigator" ? INVESTIGATOR_TOOL_SET.id : DEFAULT_AGENT_TOOL_SET.id;

/** An adapter may offer a cheap read of its runtime (a list or ping); Check in Settings uses it. */
export interface AgentRuntimeProbe {
  probe(): Promise<unknown>;
}

const hasProbe = (p: AgentRuntimePort): p is AgentRuntimePort & AgentRuntimeProbe =>
  typeof (p as Partial<AgentRuntimeProbe>).probe === "function";

/** What Check reports. `detail` is a port code or a message that names a variable, never a value. */
export interface AgentRuntimeCheckResult {
  readonly ok: boolean;
  readonly status: string;
  readonly detail: string;
}

export interface AgentRuntimeService {
  /** Adapter kinds this deployment can add. */
  kinds(): string[];
  list(): Promise<AgentRuntimeRecord[]>;
  get(id: string): Promise<AgentRuntimeRecord | null>;
  /** Throws GateError bad-input, unsupported (kind not offered) or precheck-failed (name taken). */
  add(
    createdBy: string,
    input: AddAgentRuntimeInput,
  ): Promise<{ runtime: AgentRuntimeRecord; secret: string }>;
  /** The record named so, or a new one (the key's secret is dropped: the runtime is configured). */
  ensure(createdBy: string, input: AddAgentRuntimeInput): Promise<AgentRuntimeRecord>;
  /** Revokes the runtime's agent key and marks the record; idempotent. Null when unknown. */
  revoke(id: string): Promise<AgentRuntimeRecord | null>;
  /** The adapter of a runtime, built once. Throws GateError not-found or precheck-failed. */
  port(id: string): Promise<AgentRuntimePort>;
  /** What the runtime's adapter can do; null when it cannot be built here. */
  capabilities(id: string): Promise<AgentRuntimeCapabilities | null>;
  /** A cheap read on the runtime (spec 079 D4). Null for an unknown runtime; never throws. */
  check(id: string): Promise<AgentRuntimeCheckResult | null>;
}

export interface AgentRuntimeServiceOptions {
  readonly store: RecordStorePort;
  readonly agentKeys: Pick<AgentKeyService, "create" | "revoke">;
  /** One factory per adapter kind this deployment offers. */
  readonly factories: Readonly<Record<string, AgentRuntimeFactory>>;
  /** Reads an environment variable or secret by name. */
  readonly env: (name: string) => string | undefined;
  readonly clock?: () => Date;
}

const LIST_PAGE = 200;
const MAX_NAME = 80;

const isHttpUrl = (v: string): boolean => {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

export const createAgentRuntimeService = (
  opts: AgentRuntimeServiceOptions,
): AgentRuntimeService => {
  const { store, agentKeys, factories, env } = opts;
  const clock = opts.clock ?? (() => new Date());
  const ports = new Map<string, AgentRuntimePort>();

  const list = async (): Promise<AgentRuntimeRecord[]> => {
    const out: AgentRuntimeRecord[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.query<AgentRuntimeRecord>(
        "agent-runtime",
        {},
        cursor === undefined ? { limit: LIST_PAGE } : { limit: LIST_PAGE, cursor },
      );
      out.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return out;
  };

  const validate = (input: AddAgentRuntimeInput): AddAgentRuntimeInput => {
    const name = input.name.trim();
    if (name === "" || name.length > MAX_NAME) {
      throw new GateError("bad-input", `runtime name must be 1 to ${MAX_NAME} characters`);
    }
    if (
      !(AGENT_RUNTIME_KINDS as readonly string[]).includes(input.kind) ||
      !factories[input.kind]
    ) {
      throw new GateError("unsupported", `runtime kind ${input.kind} is not available here`);
    }
    if (input.apiKeyEnv !== undefined && !secretNameSchema.safeParse(input.apiKeyEnv).success) {
      throw new GateError("bad-input", "apiKeyEnv must be an environment variable or secret name");
    }
    const remote = input.kind !== "fake";
    if (remote && (input.baseUrl === undefined || !isHttpUrl(input.baseUrl))) {
      throw new GateError("bad-input", `runtime kind ${input.kind} needs an http(s) baseUrl`);
    }
    const role = input.role ?? DEFAULT_RUNTIME_ROLE;
    if (!(RUNTIME_ROLES as readonly string[]).includes(role)) {
      throw new GateError("bad-input", `runtime role must be one of ${RUNTIME_ROLES.join(", ")}`);
    }
    return {
      name,
      kind: input.kind,
      role,
      baseUrl: remote ? (input.baseUrl as string).replace(/\/+$/, "") : undefined,
      apiKeyEnv: input.apiKeyEnv,
    };
  };

  const add: AgentRuntimeService["add"] = async (createdBy, raw) => {
    const input = validate(raw);
    if ((await list()).some((r) => r.name === input.name && r.revokedAt === null)) {
      throw new GateError("precheck-failed", "a runtime with that name already exists");
    }
    const toolSet = toolSetForRole(input.role as RuntimeRole);
    // A runtime's key keeps what its role's tool set allows (spec 113 D7): the investigator records
    // hypotheses and nothing else.
    const { key, secret } = await agentKeys.create(
      `runtime: ${input.name}`,
      createdBy,
      toolSet,
      [],
      [],
      tierOfToolSet(toolSet),
    );
    const record: AgentRuntimeRecord = {
      id: newId("agent-runtime"),
      version: 1,
      createdAt: clock(),
      name: input.name,
      kind: input.kind,
      role: input.role as RuntimeRole,
      baseUrl: input.baseUrl ?? null,
      apiKeyEnv: input.apiKeyEnv ?? null,
      keyId: key.id,
      keyPrefix: key.prefix,
      createdBy,
      revokedAt: null,
    };
    await store.put("agent-runtime", record);
    return { runtime: record, secret };
  };

  const service: AgentRuntimeService = {
    kinds: () => Object.keys(factories),
    list,
    get: (id) => store.get<AgentRuntimeRecord>("agent-runtime", id),
    add,

    async ensure(createdBy, input) {
      const existing = (await list()).find(
        (r) => r.name === input.name.trim() && r.revokedAt === null,
      );
      if (existing) return existing;
      return (await add(createdBy, input)).runtime;
    },

    async revoke(id) {
      for (;;) {
        const current = await store.get<AgentRuntimeRecord>("agent-runtime", id);
        if (!current) return null;
        await agentKeys.revoke(current.keyId);
        if (current.revokedAt !== null) return current;
        const next: AgentRuntimeRecord = {
          ...current,
          version: current.version + 1,
          revokedAt: clock().toISOString(),
        };
        try {
          await store.compareAndSet("agent-runtime", id, current.version, next);
          return next;
        } catch (err) {
          if (!isPortError(err, "VersionConflict")) throw err;
        }
      }
    },

    async port(id) {
      const cached = ports.get(id);
      if (cached) return cached;
      const record = await store.get<AgentRuntimeRecord>("agent-runtime", id);
      if (!record) throw new GateError("not-found", "no such agent runtime");
      const factory = factories[record.kind];
      if (!factory) {
        throw new GateError("unsupported", `runtime kind ${record.kind} is not available here`);
      }
      let apiKey: string | undefined;
      if (record.apiKeyEnv !== null) {
        apiKey = env(record.apiKeyEnv);
        if (apiKey === undefined || apiKey === "") {
          // Names the variable only, never a value.
          throw new GateError("precheck-failed", `${record.apiKeyEnv} is not set`);
        }
      }
      const port = factory({ record, apiKey });
      ports.set(id, port);
      return port;
    },

    async capabilities(id) {
      try {
        return (await service.port(id)).capabilities();
      } catch {
        return null;
      }
    },

    async check(id) {
      const record = await store.get<AgentRuntimeRecord>("agent-runtime", id);
      if (!record) return null;
      if (record.revokedAt !== null) {
        return { ok: false, status: "Revoked", detail: "the runtime is revoked" };
      }
      let port: AgentRuntimePort;
      try {
        port = await service.port(id);
      } catch (err) {
        // A GateError message names a variable only, never a value.
        const detail = err instanceof GateError ? err.message : "the adapter could not be built";
        return { ok: false, status: "NotConfigured", detail };
      }
      if (!hasProbe(port)) {
        return { ok: true, status: "Reachable", detail: "the adapter runs in this process" };
      }
      try {
        await port.probe();
        return { ok: true, status: "Reachable", detail: "the runtime answered" };
      } catch (err) {
        const code = isPortError(err) ? err.code : "Unreachable";
        // Port messages are fixed text (no URL, no key); show the code and that text only.
        const text = isPortError(err) ? err.message : "the runtime could not be reached";
        return { ok: false, status: code, detail: text };
      }
    },
  };
  return service;
};
