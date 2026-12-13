// Agent keys on the wire (GET/POST /api/agent-keys, POST /api/agent-keys/:id/revoke).
import { z } from "zod";
import { authzTierSchema } from "./authorization.js";
import { EXT_ENTRY_PATTERN } from "./mcp-gateway.js";

export const agentKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  /** Gateway upstream names the key may reach, or `*`; empty means none (spec 077 D4). */
  upstreams: z.array(z.string()).default([]),
  /** Repositories (`owner/name`) the key may open fix pull requests against; empty means the whole deployment list (spec 117 D2). */
  prRepos: z.array(z.string()).default([]),
  /** The key's tool-set id, or null for the default agent set (spec 078 D3 adds `+ext:` entries). */
  toolSet: z.string().nullable().default(null),
  /** What the key may do whatever its tool set lists (ADR-0100 decision 5, spec 113 D7). */
  tier: authzTierSchema.default("destructive"),
});
export type AgentKeyView = z.infer<typeof agentKeySchema>;

export const agentKeyListSchema = z.object({ keys: z.array(agentKeySchema) });
export type AgentKeyList = z.infer<typeof agentKeyListSchema>;

/** The 201 body of a create: the raw secret is shown once. */
export const createdAgentKeySchema = z.object({ key: agentKeySchema, secret: z.string() });
export type CreatedAgentKey = z.infer<typeof createdAgentKeySchema>;

export const revokedAgentKeySchema = z.object({ key: agentKeySchema });
export type RevokedAgentKey = z.infer<typeof revokedAgentKeySchema>;

/** POST /api/agent-keys. The key's name rules (length, characters) stay with the service. */
export const createAgentKeyRequestSchema = z.object({
  name: z.string().max(100),
  /** Upstream names or `*` (spec 077 D4). Omitted means none. */
  upstreams: z.array(z.string().min(1).max(64)).max(50).optional(),
  /** Repositories `owner/name` narrowing IP_AGENT_PR_REPOS for this key (spec 117 D2). Omitted means all of them. */
  prRepos: z.array(z.string().min(1).max(200)).max(50).optional(),
  /**
   * Pass-through tool entries (spec 078 D3): `ext:*` or `ext:<server>`. Omitted means none. The
   * key's tool set becomes the default agent set plus these entries.
   */
  extTools: z
    .array(z.string().regex(EXT_ENTRY_PATTERN, "ext:* or ext:<server>"))
    .max(50)
    .optional(),
  /** The key's tier; omitted means `read-only` (spec 113 D7). */
  tier: authzTierSchema.optional(),
});
export type CreateAgentKeyRequest = z.infer<typeof createAgentKeyRequestSchema>;

/** `:id` of POST /api/agent-keys/:id/revoke. */
export const agentKeyIdParamSchema = z.object({ id: z.string().min(1) });

/** PUT /api/agent-keys/:id/tier. */
export const setAgentKeyTierRequestSchema = z.object({ tier: authzTierSchema });
export type SetAgentKeyTierRequest = z.infer<typeof setAgentKeyTierRequestSchema>;
