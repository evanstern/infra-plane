// Spec 117 D2: the agent-key client sends prRepos only when set, and reads it back.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgentKey } from "../app/lib/api";

afterEach(() => vi.unstubAllGlobals());

const KEY = {
  id: "k1",
  name: "fixer",
  prefix: "abcd1234",
  createdAt: "2026-12-12T10:00:00.000Z",
  lastUsedAt: null,
  revokedAt: null,
  upstreams: [],
  prRepos: ["demo/infra"],
  toolSet: null,
};

describe("createAgentKey", () => {
  it("sends prRepos when given and omits it when empty", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: unknown, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ key: KEY, secret: "ipk_x" }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const made = await createAgentKey("fixer", "csrf", [], [], ["demo/infra"]);
    expect(made.key.prRepos).toEqual(["demo/infra"]);
    await createAgentKey("plain", "csrf");
    expect(bodies[0]).toMatchObject({ name: "fixer", prRepos: ["demo/infra"] });
    expect(bodies[1]).toEqual({ name: "plain" });
  });
});
