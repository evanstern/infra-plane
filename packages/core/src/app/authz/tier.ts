// What tier a key without one keeps (spec 113 D7). Separate from the service so agent keys can use it.
import type { AuthzTier } from "../../ports/authorization.js";
import { parseToolSetId } from "../operations/tool-sets.js";

/** The tier a key without one keeps: what its tool set allows today (spec 113 D7). */
export const tierOfToolSet = (toolSet: string | null | undefined): AuthzTier => {
  const base = toolSet == null ? null : parseToolSetId(toolSet).base;
  return base === "agent.investigator" ? "reversible" : "destructive";
};
