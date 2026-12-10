// Who acted (ADR-0021). The shape every actor takes on the wire and in stored records.
import { z } from "zod";

export const ACTOR_KINDS = ["operator", "agent", "anonymous", "system"] as const;
export const actorKindSchema = z.enum(ACTOR_KINDS);
export type ActorKind = z.infer<typeof actorKindSchema>;

export const actorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("operator"), subject: z.string(), issuer: z.string() }),
  z.object({ kind: z.literal("agent"), keyId: z.string() }),
  z.object({ kind: z.literal("anonymous") }),
  z.object({ kind: z.literal("system") }),
]);
export type ActorView = z.infer<typeof actorSchema>;
