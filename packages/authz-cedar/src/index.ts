// The Cedar adapter of the authorization port (ADR-0100, spec 113): Cedar's WASM build, in
// process. The shipped schema and base policy set live in ../policies; a deployment adds policies
// (IP_AUTHZ_POLICY_FILE) that are validated against the schema when the adapter is built. Each role
// binding becomes a policy linked from a role template, so a decision names the binding that
// granted it. Nothing here touches the network or the disk after start-up.
import { readFileSync } from "node:fs";
import cedar from "@cedar-policy/cedar-wasm/nodejs";
import {
  AUTHZ_ACTIONS,
  type AuthorizationPort,
  type AuthzBinding,
  type AuthzDecision,
  type AuthzRequest,
  type AuthzValidation,
  operationRegistry,
  type ToolActionSpec,
  toolActionSpecs,
} from "@infra-plane/core";
import { generatedSchemaText } from "./schema.js";

export { generatedSchemaText } from "./schema.js";

const policiesUrl = (name: string): URL => new URL(`../policies/${name}`, import.meta.url);

/** The shipped schema, as Cedar text. */
export const SHIPPED_SCHEMA: string = readFileSync(policiesUrl("schema.cedarschema"), "utf8");
/** The shipped base policy set (role templates, tier caps, the approval rule), as Cedar text. */
export const SHIPPED_BASE_POLICIES: string = readFileSync(policiesUrl("base.cedar"), "utf8");

/** The shipped schema plus the actions generated from these tools (the whole registry by default). */
export const schemaFor = (
  tools: readonly ToolActionSpec[] = toolActionSpecs(operationRegistry.list),
): string => `${SHIPPED_SCHEMA}\n${generatedSchemaText(tools)}`;

/**
 * True when `text` is Cedar that parses, holds only static policies (no template) and validates
 * against the schema in strict mode (spec 184 D4). Text with no policy in it, only comments, is
 * valid. Nothing is loaded or stored: the retrospective uses this to check a snippet it will only
 * show to an operator.
 */
export const validatePolicySnippet = (
  text: string,
  tools: readonly ToolActionSpec[] = toolActionSpecs(operationRegistry.list),
): boolean => {
  const parts = cedar.policySetTextToParts(text);
  if (parts.type === "failure" || parts.policy_templates.length > 0) return false;
  const staticPolicies: Record<string, string> = {};
  parts.policies.forEach((p, i) => {
    staticPolicies[`snippet#${i}`] = p;
  });
  const v = cedar.validate({
    schema: schemaFor(tools),
    policies: { staticPolicies, templates: {} },
    validationSettings: { mode: "strict" },
  });
  return v.type === "success" && v.validationErrors.length === 0;
};

export interface PolicySource {
  /** A name for messages and `policySources`: a file name, never a path. */
  readonly name: string;
  readonly text: string;
}

export interface CedarAuthorizationOptions {
  /** Extra policies from the deployment; validated against the schema. */
  readonly extraPolicies?: readonly PolicySource[];
  /** Replaces the shipped schema, generated part included; tests only. */
  readonly schema?: string;
  /** The tool actions the schema is generated from; the operation registry when absent. */
  readonly tools?: readonly ToolActionSpec[];
  /** Replaces the shipped base set; tests only. */
  readonly basePolicies?: string;
}

interface Loaded {
  readonly staticPolicies: Record<string, string>;
  readonly templates: Record<string, string>;
  /** Policy id to its `@reason` text. */
  readonly reasons: Map<string, string>;
  /** Ids of policies annotated `@mode("log-only")` (ADR-0133 decision 7). */
  readonly logOnly: Set<string>;
  readonly errors: { policyId: string; message: string }[];
}

/** The page that explains tool actions and `in` (spec 172 D2, D10). */
export const POLICY_HELP_PAGE = "docs/help/write-a-policy.md";

const ENTITY = (type: string, id: string) => ({ type, id });
const ESTATE = "estate";
/** The resource of the household status page (ADR-0126); the household role reads it and nothing else. */
const HOUSEHOLD = "household-status";

const errorText = (e: { message: string; help?: string | null }): string =>
  e.help ? `${e.message} (${e.help})` : e.message;

const load = (sources: readonly PolicySource[]): Loaded => {
  const out: Loaded = {
    staticPolicies: {},
    templates: {},
    reasons: new Map(),
    logOnly: new Set(),
    errors: [],
  };
  for (const src of sources) {
    const parts = cedar.policySetTextToParts(src.text);
    if (parts.type === "failure") {
      for (const e of parts.errors) out.errors.push({ policyId: src.name, message: errorText(e) });
      continue;
    }
    const take = (texts: readonly string[], template: boolean): void => {
      texts.forEach((text, i) => {
        const json = template ? cedar.templateToJson(text) : cedar.policyToJson(text);
        if (json.type === "failure") {
          for (const e of json.errors) {
            out.errors.push({ policyId: `${src.name}#${i}`, message: errorText(e) });
          }
          return;
        }
        const ann = json.json.annotations ?? {};
        const id = ann.id ?? `${src.name}#${template ? "t" : "p"}${i}`;
        // ADR-0133 decision 2: `action ==` a coarse action no longer matches the tool calls inside it.
        const scope = json.json.action as { op?: string; entity?: { type?: string; id?: string } };
        if (
          scope.op === "==" &&
          scope.entity?.type === "Action" &&
          (AUTHZ_ACTIONS as readonly string[]).includes(scope.entity.id ?? "")
        ) {
          out.errors.push({
            policyId: id,
            message: `compares action == Action::"${scope.entity.id}", which no longer matches the tool calls inside that action; write action in Action::"${scope.entity.id}" (see ${POLICY_HELP_PAGE})`,
          });
          return;
        }
        const taken = id in out.staticPolicies || id in out.templates;
        if (taken) {
          out.errors.push({ policyId: id, message: `policy id "${id}" is used twice` });
          return;
        }
        if (template) out.templates[id] = text;
        else out.staticPolicies[id] = text;
        if (ann.reason) out.reasons.set(id, ann.reason);
        if (ann.mode !== undefined) {
          if (ann.mode === "log-only") out.logOnly.add(id);
          else {
            out.errors.push({
              policyId: id,
              message: `@mode must be "log-only" (the only mode there is), not "${ann.mode}"`,
            });
          }
        }
      });
    };
    take(parts.policies, false);
    take(parts.policy_templates, true);
  }
  return out;
};

/** A binding's links: one per scope key that lies on the resource's path to the root. */
const linksFor = (
  b: AuthzBinding,
  chain: ReadonlySet<string>,
): {
  templateId: string;
  newId: string;
  values: Record<string, { type: string; id: string }>;
}[] => {
  const type =
    b.principal.kind === "user" ? "User" : b.principal.kind === "group" ? "Group" : "AgentKey";
  if (b.role === "household") {
    // A fixed resource: one link, and only when the request is about that resource.
    return chain.has(HOUSEHOLD)
      ? [
          {
            templateId: "role-household",
            newId: b.id,
            values: { "?principal": ENTITY(type, b.principal.id) },
          },
        ]
      : [];
  }
  const scope = b.scope === "all" ? [ESTATE] : b.scope;
  const out: ReturnType<typeof linksFor> = [];
  scope.forEach((key, i) => {
    if (!chain.has(key)) return;
    out.push({
      templateId: `role-${b.role}`,
      newId: scope.length === 1 && b.scope === "all" ? b.id : `${b.id}#${i}`,
      values: { "?principal": ENTITY(type, b.principal.id), "?resource": ENTITY("Resource", key) },
    });
  });
  return out;
};

const baseId = (id: string): string => {
  const at = id.lastIndexOf("#");
  return at > 0 ? id.slice(0, at) : id;
};

export const createCedarAuthorization = (
  options: CedarAuthorizationOptions = {},
): AuthorizationPort => {
  const schema = options.schema ?? schemaFor(options.tools);
  const sources: PolicySource[] = [
    { name: "base.cedar", text: options.basePolicies ?? SHIPPED_BASE_POLICIES },
    ...(options.extraPolicies ?? []),
  ];
  const loaded = load(sources);
  const loadErrors = [...loaded.errors];
  const schemaCheck = cedar.checkParseSchema(schema);
  if (schemaCheck.type === "failure") {
    for (const e of schemaCheck.errors)
      loadErrors.push({ policyId: "schema", message: errorText(e) });
  }

  const policySet = {
    staticPolicies: loaded.staticPolicies,
    templates: loaded.templates,
  };
  // The enforced set leaves out the log-only policies; the full set is evaluated beside it.
  const without = (all: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(all).filter(([id]) => !loaded.logOnly.has(id)));
  const enforcedSet = {
    staticPolicies: without(loaded.staticPolicies),
    templates: without(loaded.templates),
  };

  const validate = (): AuthzValidation => {
    const errors = [...loadErrors];
    if (errors.length === 0) {
      const v = cedar.validate({
        schema,
        policies: policySet,
        validationSettings: { mode: "strict" },
      });
      if (v.type === "failure") {
        for (const e of v.errors) errors.push({ policyId: "policy-set", message: errorText(e) });
      } else {
        for (const e of v.validationErrors) {
          errors.push({ policyId: e.policyId, message: errorText(e.error) });
        }
      }
    }
    return { ok: errors.length === 0, errors };
  };

  const deny = (reason: string, policyIds: readonly string[] = []): AuthzDecision => ({
    decision: "deny",
    policyIds,
    reason,
  });

  return {
    decide(request: AuthzRequest): AuthzDecision {
      if (loadErrors.length > 0) return deny("the policy set did not load");
      const { principal, resource, context } = request;
      const ancestors = [...resource.ancestors];
      const chain = [resource.key, ...ancestors];
      const entities: unknown[] = [{ uid: ENTITY("Resource", ESTATE), attrs: {}, parents: [] }];
      chain.forEach((key, i) => {
        if (key === ESTATE) return;
        const next = chain[i + 1];
        entities.push({
          uid: ENTITY("Resource", key),
          attrs: {},
          parents: [ENTITY("Resource", next ?? ESTATE)],
        });
      });
      const groups =
        principal.kind === "user" ? principal.groups.map((g) => ENTITY("Group", g)) : [];
      entities.push(
        principal.kind === "user"
          ? { uid: ENTITY("User", principal.id), attrs: {}, parents: groups }
          : { uid: ENTITY("AgentKey", principal.id), attrs: { tier: principal.tier }, parents: [] },
      );
      // A tool action is a member of its coarse group, so `action in Action::"read"` matches it.
      const actions: unknown[] = [];
      if (request.group !== undefined && request.group !== request.action) {
        actions.push(
          {
            uid: ENTITY("Action", request.action),
            attrs: {},
            parents: [ENTITY("Action", request.group)],
          },
          { uid: ENTITY("Action", request.group), attrs: {}, parents: [] },
        );
      }
      entities.push(...actions);
      const links = request.bindings.flatMap((b) => linksFor(b, new Set([ESTATE, ...chain])));
      const callContext = {
        effect: context.effect ?? "change",
        reversible: context.reversible ?? true,
        destructive: context.destructive ?? false,
        proposedBySelf: context.proposedBySelf ?? false,
        otherApprovers: context.otherApprovers ?? 1,
        taint: context.taint ?? "clean",
        ...(context.input === undefined ? {} : { input: context.input as never }),
        ...(request.action === "ext.read" || request.action === "ext.change"
          ? {
              server: context.server ?? "",
              tool: context.tool ?? "",
              delegated: context.delegated ?? false,
            }
          : {}),
        ...((request.action === "sandbox.open" || request.action === "sandbox.open.elevated") &&
        context.sandbox !== undefined
          ? context.sandbox
          : {}),
      };
      const evaluate = (set: typeof policySet, templateLinks: typeof links) =>
        cedar.isAuthorized({
          principal: ENTITY(principal.kind === "user" ? "User" : "AgentKey", principal.id),
          action: ENTITY("Action", request.action),
          resource: ENTITY("Resource", resource.key),
          context: callContext,
          policies: { ...set, templateLinks },
          entities: entities as never,
        });
      const answer = evaluate(
        loaded.logOnly.size === 0 ? policySet : enforcedSet,
        links.filter((l) => !loaded.logOnly.has(l.templateId)),
      );
      if (answer.type === "failure") return deny("the policy engine could not decide");
      const { decision, diagnostics } = answer.response;
      const ids = [...new Set(diagnostics.reason.map(baseId))];
      if (decision === "allow") {
        if (loaded.logOnly.size > 0) {
          // Would the log-only policies, added to the enforced ones, have denied this?
          const full = evaluate(policySet, links);
          if (full.type === "success" && full.response.decision === "deny") {
            const wouldIds = [...new Set(full.response.diagnostics.reason.map(baseId))].filter(
              (id) => loaded.logOnly.has(id),
            );
            if (wouldIds.length > 0) {
              return {
                decision: "allow",
                policyIds: ids,
                reason: "allowed",
                wouldDeny: { policyIds: wouldIds },
              };
            }
          }
        }
        return { decision: "allow", policyIds: ids, reason: "allowed" };
      }
      const reasons = ids.map((id) => loaded.reasons.get(id)).filter((r): r is string => !!r);
      return deny(reasons.join("; "), ids);
    },
    validate,
    capabilities: () => ({
      engine: "cedar",
      roles: true,
      policySources: sources.map((s) => s.name),
    }),
  };
};
