// Who acted (ADR-0021). The shape every actor takes on the wire and in stored records.
import { z } from "zod";

export const ACTOR_KINDS = ["operator", "agent", "anonymous", "system"] as const;
export const actorKindSchema = z.enum(ACTOR_KINDS);
export type ActorKind = z.infer<typeof actorKindSchema>;

export const actorSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("operator"),
    subject: z.string(),
    issuer: z.string(),
    /** The operator's display name from the identity claims; set on new audit entries only (spec 099 D5). */
    name: z.string().optional(),
  }),
  z.object({
    kind: z.literal("agent"),
    keyId: z.string(),
    /** The agent key's label, read when the timeline is served; never stored (spec 099 D5). */
    label: z.string().optional(),
  }),
  z.object({ kind: z.literal("anonymous") }),
  z.object({ kind: z.literal("system") }),
]);
export type ActorView = z.infer<typeof actorSchema>;

/**
 * The actor as the gateway, the core and the audit chain share it (spec 171 D3). The core's own
 * `Actor` is this type; the wire form (`ActorView`) is the same shape.
 */
export type Actor = ActorView;
