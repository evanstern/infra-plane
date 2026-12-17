// The first gateway caller-auth adapter (ADR-0070, spec 077 D1; spec 171 D5): the caller is an agent
// key (ADR-0013). It lives in the app layer because it joins two things the gateway package never
// sees together: the app's agent-key service and the gateway's caller-auth port. The raw key is read
// from `Authorization: Bearer <key>`, verified, and never kept: the result carries the key's id,
// name and upstream list, no secret.
import type { AgentKeyService } from "@infra-plane/core";
import type { GatewayAuthResult, GatewayCallerAuthPort } from "@infra-plane/gateway";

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
      caller: {
        id: key.id,
        name: key.name,
        upstreams: [...(key.upstreams ?? [])],
        // The key acts for the operator who made it (spec 180 D7); `via` stays the default.
        subject: key.createdBy,
      },
    };
  },
});
