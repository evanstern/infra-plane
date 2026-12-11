import { z } from "zod";
import { defineOperation } from "./registry.js";

export const whoami = defineOperation({
  id: "whoami",
  description: "Returns the id and name of the agent key this session authenticates with.",
  input: z.object({}),
  effect: "read",
  hints: { readOnly: true, destructive: false, idempotent: true },
  run: async (ctx) => ({ keyId: ctx.caller?.keyId, name: ctx.caller?.keyName }),
});
