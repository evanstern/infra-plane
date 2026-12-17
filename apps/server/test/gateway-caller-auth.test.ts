// Spec 077 T004: the agent-key caller-auth adapter against the GatewayCallerAuthPort contract, plus
// the key's `upstreams` list.

import { createAgentKeyService } from "@infra-plane/core";
import { gatewayCallerAuthContract } from "@infra-plane/gateway/test/contract";
import { createMemoryStore } from "@infra-plane/store-memory";
import { describe, expect, it } from "vitest";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";

gatewayCallerAuthContract("agent keys", async () => {
  const keys = createAgentKeyService(createMemoryStore());
  const { key, secret } = await keys.create("agent-one", "op-1", null, ["demo", "wiki"]);
  const revoked = await keys.create("agent-old", "op-1", null, ["*"]);
  await keys.revoke(revoked.key.id);
  return {
    port: createAgentKeyCallerAuth(keys),
    valid: {
      authorization: `Bearer ${secret}`,
      caller: {
        id: key.id,
        name: "agent-one",
        upstreams: ["demo", "wiki"],
        subject: "op-1",
      },
    },
    invalid: `Bearer ${revoked.secret}`,
    async cleanup() {},
  };
});

describe("agent keys and upstreams", () => {
  it("a key with no list reaches nothing, and a list is trimmed and de-duplicated", async () => {
    const keys = createAgentKeyService(createMemoryStore());
    const none = await keys.create("a", "op");
    expect(none.key.upstreams).toEqual([]);
    const some = await keys.create("b", "op", null, [" demo ", "demo", "", "*"]);
    expect(some.key.upstreams).toEqual(["demo", "*"]);
    const auth = createAgentKeyCallerAuth(keys);
    const r = await auth.authenticate(`bearer ${some.secret}`);
    expect(r).toMatchObject({ ok: true, caller: { upstreams: ["demo", "*"] } });
    expect((await keys.list()).map((k) => k.upstreams?.length).sort()).toEqual([0, 2]);
  });
});
