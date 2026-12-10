// Agent keys on the wire (GET/POST /api/agent-keys, POST /api/agent-keys/:id/revoke).
import { z } from "zod";

export const agentKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
});
export type AgentKeyView = z.infer<typeof agentKeySchema>;

export const agentKeyListSchema = z.object({ keys: z.array(agentKeySchema) });
export type AgentKeyList = z.infer<typeof agentKeyListSchema>;

/** The 201 body of a create: the raw secret is shown once. */
export const createdAgentKeySchema = z.object({ key: agentKeySchema, secret: z.string() });
export type CreatedAgentKey = z.infer<typeof createdAgentKeySchema>;

export const revokedAgentKeySchema = z.object({ key: agentKeySchema });
export type RevokedAgentKey = z.infer<typeof revokedAgentKeySchema>;
