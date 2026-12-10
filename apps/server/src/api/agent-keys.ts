// Agent-key management (T031). Operator session only; mounted under /api, so requireSession and
// requireCsrf already ran. Every call is audited; the raw key never reaches the audit log.
//
// GET  /api/agent-keys             → 200 { keys: AgentKeyJson[] }
// POST /api/agent-keys { name }    → 201 { key: AgentKeyJson, secret }
// POST /api/agent-keys/:id/revoke  → 200 { key: AgentKeyJson } | 404 not-found
import {
  type AgentKeyList,
  type AgentKeyView,
  agentKeyIdParamSchema,
  type CreateAgentKeyRequest,
  type CreatedAgentKey,
  createAgentKeyRequestSchema,
  type DeepReadonly,
  type RevokedAgentKey,
} from "@infra-plane/contracts";
import { AgentKeyNameError, type AgentKeyView as CoreAgentKeyView } from "@infra-plane/core";
import { Hono } from "hono";
import { operatorActor } from "../auth/session.js";
import type { AppEnv } from "../env.js";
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
  }) satisfies AgentKeyJson;

export const agentKeyRoutes = (): Hono<AppEnv> => {
  const r = new Hono<AppEnv>();

  r.get("/", async (c) => {
    const { agentKeys, audit } = c.get("services");
    const keys = await agentKeys.list();
    await audit.record({
      actor: operatorActor(c.get("session")),
      surface: "ui",
      tool: "agent_key.list",
      outcome: "succeeded",
    });
    return c.json({ keys: keys.map(agentKeyJson) } satisfies DeepReadonly<AgentKeyList>);
  });

  r.post("/", async (c) => {
    const { agentKeys, audit } = c.get("services");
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
        actor,
        surface: "ui",
        tool: "agent_key.create",
        args: input ? { name: input.name } : {},
        outcome: "refused",
        reason,
      });
      return sendError(c, "bad-input", reason, details);
    };
    if (!input) return refuse("body must be JSON { name: string }", inputError?.details);
    try {
      const { key, secret } = await agentKeys.create(input.name, session.subject);
      await audit.record({
        actor,
        surface: "ui",
        tool: "agent_key.create",
        target: { agentKeyId: key.id },
        args: { name: key.name },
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

  return r;
};
