// Spec 096 D4, D5: the docs tools are on with the bundled wiki and off with IP_APP_DOCS=off, and
// the passive app-docs source is gone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const DOCS = ["docs_index", "docs_search", "docs_read"];

const mintKey = async (h: Harness): Promise<string> => {
  const r = await signIn(h, "operator@example.internal");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie ?? ""}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${r.cookie ?? ""}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "docs-tools" }),
  });
  return ((await res.json()) as { secret: string }).secret;
};

let rpcId = 0;
const rpc = async (h: Harness, secret: string, method: string, params: unknown) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return (await res.json()) as { result?: Record<string, unknown> };
};

const names = async (h: Harness, secret: string): Promise<string[]> =>
  (((await rpc(h, secret, "tools/list", {})).result?.tools ?? []) as { name: string }[]).map(
    (t) => t.name,
  );

describe("docs tools with IP_APP_DOCS on", () => {
  let h: Harness;
  let secret = "";
  beforeAll(async () => {
    h = await startHarness({ configEnv: { IP_APP_DOCS: "on", IP_APP_VERSION: "9.9.9" } });
    secret = await mintKey(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("offers the three read tools to an agent key", async () => {
    expect(await names(h, secret)).toEqual(expect.arrayContaining(DOCS));
  });

  it("reads a note of the bundled wiki with its page and the app version", async () => {
    const res = await rpc(h, secret, "tools/call", {
      name: "docs_read",
      arguments: { note: "create-a-schedule" },
    });
    const sc = res.result?.structuredContent as {
      version: string;
      note: { page: string; text: string };
    };
    expect(sc.version).toBe("9.9.9");
    expect(sc.note.page).toBe("/agents");
    expect(sc.note.text).toContain("New schedule");
  });
});

describe("docs tools with IP_APP_DOCS=off", () => {
  it("leaves the tools out of the list", async () => {
    const h = await startHarness({ configEnv: { IP_APP_DOCS: "off" } });
    try {
      const secret = await mintKey(h);
      const listed = await names(h, secret);
      for (const id of DOCS) expect(listed).not.toContain(id);
    } finally {
      await h.close();
    }
  });
});
