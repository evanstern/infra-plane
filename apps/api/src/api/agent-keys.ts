// Agent-key management (T031). Operator session only; mounted under /api, so requireSession and
// requireCsrf already ran. Every call is audited; the raw key never reaches the audit log.
//
// GET  /api/agent-keys             → 200 { keys: AgentKeyJson[] }
// POST /api/agent-keys { name, upstreams?, prRepos? } → 201 { key: AgentKeyJson, secret }
//                                   `upstreams`: gateway upstream names or `*` (spec 077 D4)
//                                   `prRepos`: `owner/name`, a subset of IP_AGENT_PR_REPOS (spec 117 D2)
// POST /api/agent-keys/:id/revoke  → 200 { key: AgentKeyJson } | 404 not-found
import {
  type AgentKeyList,
  type AgentKeyView,
  agentKeyIdParamSchema,
  type CreateAgentKeyRequest,
  type CreatedAgentKey,
  createAgentKeyRequestSchema,
  type DeepReadonly,
  GATEWAY_ALL_UPSTREAMS,
  MCP_UPSTREAM_NAME_PATTERN,
  type RevokedAgentKey,
  setAgentKeyTierRequestSchema,
} from "@infra-plane/contracts";
import {
  AgentKeyNameError,
  type AgentKeyView as CoreAgentKeyView,
  toolSetIdWithExt,
} from "@infra-plane/core";
import { Hono } from "hono";
import { operatorActor } from "../auth/session.js";
import type { ApiEnv } from "../env.js";
import { sendError } from "../errors.js";
import { type InputError, isInputError, parseInput, readBody } from "./input.js";

export type AgentKeyJson = DeepReadonly<AgentKeyView>;

export const agentKeyJson = (k: CoreAgentKeyView) =>
  ({
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    createdAt: new Date(k.createdAt).toISOString(),
    lastUsedAt: k.lastUsedAt,
    revokedAt: k.revokedAt,
    upstreams: [...(k.upstreams ?? [])],
    prRepos: [...(k.prRepos ?? [])],
    toolSet: k.toolSet,
    tier: k.tier,
  }) satisfies AgentKeyJson;

export const agentKeyRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", async (c) => {
    const { agentKeys, audit } = c.get("services");
    const keys = await agentKeys.list();
    await audit.record({
      kind: "change",
      actor: operatorActor(c.get("session")),
      surface: "ui",
      tool: "agent_key.list",
      outcome: "succeeded",
    });
    return c.json({ keys: keys.map(agentKeyJson) } satisfies DeepReadonly<AgentKeyList>);
  });

  r.post("/", async (c) => {
    const { agentKeys, audit, agentPr } = c.get("services");
    const session = c.get("session");
    const actor = operatorActor(session);
    const raw = await readBody(c);
    let input: CreateAgentKeyRequest | null = null;
    let inputError: InputError | undefined;
    try {
      input = parseInput(createAgentKeyRequestSchema, raw);
    } catch (err) {
      if (!isInputError(err)) throw err;
      inputError = err;
    }
    const refuse = async (reason: string, details?: unknown) => {
      await audit.record({
        kind: "change",
        actor,
        surface: "ui",
        tool: "agent_key.create",
        args: input
          ? {
              name: input.name,
              upstreams: input.upstreams ?? [],
              extTools: input.extTools ?? [],
              prRepos: input.prRepos ?? [],
            }
          : {},
        outcome: "refused",
        reason,
      });
      return sendError(c, "bad-input", reason, details);
    };
    if (!input) return refuse("body must be JSON { name: string }", inputError?.details);
    const upstreams = [...new Set((input.upstreams ?? []).map((u) => u.trim()))].filter(
      (u) => u !== "",
    );
    const badUpstream = upstreams.find(
      (u) => u !== GATEWAY_ALL_UPSTREAMS && !MCP_UPSTREAM_NAME_PATTERN.test(u),
    );
    if (badUpstream !== undefined) {
      return refuse(`upstreams must be lower-case names (a-z, 0-9, -) or "*": ${badUpstream}`);
    }
    // A key may only narrow the deployment list (spec 117 D2): a repository outside it is refused.
    const prRepos = [...new Set((input.prRepos ?? []).map((r) => r.trim()))].filter(
      (r) => r !== "",
    );
    const outside = prRepos.find((r) => !(agentPr?.repos ?? []).includes(r));
    if (outside !== undefined) {
      return refuse(`prRepos: ${outside} is not in the deployment's IP_AGENT_PR_REPOS list`);
    }
    try {
      const { key, secret } = await agentKeys.create(
        input.name,
        session.subject,
        toolSetIdWithExt(input.extTools ?? []),
        upstreams,
        prRepos,
        input.tier ?? "read-only",
      );
      await audit.record({
        kind: "change",
        actor,
        surface: "ui",
        tool: "agent_key.create",
        target: { agentKeyId: key.id },
        args: {
          name: key.name,
          upstreams: key.upstreams ?? [],
          prRepos: key.prRepos ?? [],
          toolSet: key.toolSet,
          tier: key.tier,
        },
        outcome: "succeeded",
      });
      return c.json(
        { key: agentKeyJson(key), secret } satisfies DeepReadonly<CreatedAgentKey>,
        201,
      );
    } catch (err) {
      if (err instanceof AgentKeyNameError) return refuse(err.message);
      throw err;
    }
  });

  r.post("/:id/revoke", async (c) => {
    const { agentKeys, audit } = c.get("services");
    const { id } = parseInput(agentKeyIdParamSchema, c.req.param());
    const key = await agentKeys.revoke(id);
    await audit.record({
      kind: "change",
      actor: operatorActor(c.get("session")),
      surface: "ui",
      tool: "agent_key.revoke",
      target: { agentKeyId: id },
      outcome: key ? "succeeded" : "refused",
      reason: key ? null : "no such agent key",
    });
    if (!key) return sendError(c, "not-found", "no such agent key");
    return c.json({ key: agentKeyJson(key) } satisfies DeepReadonly<RevokedAgentKey>);
  });

  r.put("/:id/tier", async (c) => {
    const { agentKeys, audit } = c.get("services");
    const actor = operatorActor(c.get("session"));
    const { id } = parseInput(agentKeyIdParamSchema, c.req.param());
    const { tier } = parseInput(setAgentKeyTierRequestSchema, await readBody(c));
    const key = await agentKeys.setTier(id, tier);
    await audit.record({
      kind: "change",
      actor,
      surface: "ui",
      tool: "agent_key.set_tier",
      target: { agentKeyId: id },
      args: { tier },
      outcome: key ? "succeeded" : "refused",
      reason: key ? null : "no such agent key",
    });
    if (!key) return sendError(c, "not-found", "no such agent key");
    return c.json({ key: agentKeyJson(key) } satisfies DeepReadonly<RevokedAgentKey>);
  });

  return r;
};
