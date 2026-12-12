// The first gateway caller-auth adapter (ADR-0070, spec 077 D1): the caller is an agent key
// (ADR-0013). It lives in the core because it only wraps the agent-key service. The raw key is
// read from `Authorization: Bearer <key>`, verified, and never kept: the result carries the key's
// id, name and upstream list, no secret.
import type { GatewayAuthResult, GatewayCallerAuthPort } from "../../ports/gateway-caller-auth.js";
import type { AgentKeyService } from "../agent-keys.js";

const BEARER = /^Bearer\s+(\S+)\s*$/i;

export const createAgentKeyCallerAuth = (
  agentKeys: Pick<AgentKeyService, "verify">,
): GatewayCallerAuthPort => ({
  kind: "agent-keys",
  async authenticate(authorization): Promise<GatewayAuthResult> {
    if (authorization === undefined || authorization.trim() === "") {
      return { ok: false, reason: "missing" };
    }
    const m = BEARER.exec(authorization);
    if (!m?.[1]) return { ok: false, reason: "invalid" };
    const key = await agentKeys.verify(m[1]);
    if (!key) return { ok: false, reason: "invalid" };
    return {
      ok: true,
      caller: { id: key.id, name: key.name, upstreams: [...(key.upstreams ?? [])] },
    };
  },
});
