// Cedar snippets for policy hints (spec 184 D4), built by code from the facts of a finding. Nothing
// here reads or writes a policy: the text is only shown to the operator, who copies it.
import { createHash } from "node:crypto";
import { AUTHZ_ACTIONS } from "../../../ports/authorization.js";

export interface PermitSpec {
  readonly principalType: "User" | "AgentKey";
  readonly principalId: string;
  readonly action: string;
  /** A resource key (`vm:900`) or a parent group key (`host:demo-web`). */
  readonly resource: string;
}

/** A Cedar string literal; control characters are dropped, quotes and backslashes escaped. */
const lit = (s: string): string => {
  const clean = [...s].filter((c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f).join("");
  return `"${clean.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
};

const actionClause = (action: string): string =>
  (AUTHZ_ACTIONS as readonly string[]).includes(action)
    ? `action in Action::${lit(action)}`
    : `action == Action::${lit(action)}`;

/** A permit for the principal, action and resource (or everything under a parent group). */
export const permitSnippet = (s: PermitSpec, grouped = /^host:/.test(s.resource)): string => {
  const id = createHash("sha256")
    .update([s.principalType, s.principalId, s.action, s.resource].join("\u0000"))
    .digest("hex")
    .slice(0, 8);
  return [
    "// Suggested by the weekly retrospective from repeated denials. Read it, narrow it if you can,",
    "// and add it to your own policy file yourself; the retrospective never writes a policy.",
    `@id(${lit(`hint-permit-${id}`)})`,
    "permit (",
    `  principal == ${s.principalType}::${lit(s.principalId)},`,
    `  ${actionClause(s.action)},`,
    `  resource ${grouped ? "in" : "=="} Resource::${lit(s.resource)}`,
    ");",
  ].join("\n");
};

/** A commented-out example for an autonomy candidate; agent autonomy does not exist yet (TASK-78). */
export const autonomyExample = (planAction: string): string =>
  [
    "// Not usable yet: an agent key cannot approve a plan (forbid-agent-decides in the base set),",
    "// and agent autonomy for reversible plans is TASK-78. When it exists, a policy for this plan",
    "// would be written about the action below. Shown as a comment so nothing here can take effect.",
    `// @id(${lit(`autonomy-${planAction.replace(/[^a-z0-9]+/gi, "-")}`)})`,
    "// permit (",
    "//   principal is AgentKey,",
    '//   action == Action::"tool:apply_change",',
    "//   resource",
    "// )",
    `// when { context has input && context.input.action == ${lit(planAction)} };`,
  ].join("\n");
