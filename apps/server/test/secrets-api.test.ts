// Spec 057 T007 and T008: GET /api/secrets over HTTP, the secret.rotation-overdue Inbox item, and
// list_secrets over MCP. Fake sources only.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inboxListSchema, secretInventorySchema } from "@infra-plane/contracts";
import { createSecretsService } from "@infra-plane/core";
import { demoSecretSource } from "@infra-plane/secrets-fake";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

// The base golden is taken with a document source, so it lists the knowledge tools (spec 120); this harness has none.
const NO_KNOWLEDGE = (t: { name: string }): boolean =>
  t.name !== "knowledge_search" && t.name !== "knowledge_fetch";

const enc = encodeURIComponent;
const GOLDEN = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/mcp-tools-list.secrets.golden.json",
);

interface Operator {
  readonly cookie: string;
  readonly csrf: string;
}
const operatorOf = async (h: Harness): Promise<Operator> => {
  const r = await signIn(h, "operator@example.internal");
  const cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  return { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};
const get = (h: Harness, op: Operator, path: string) =>
  h.app.request(path, {
    headers: { cookie: `ip_session=${op.cookie}`, origin: ORIGIN, "x-csrf-token": op.csrf },
  });
const mintKey = async (h: Harness, op: Operator): Promise<string> => {
  const res = await h.app.request("/api/agent-keys", {
    method: "POST",
    headers: {
      cookie: `ip_session=${op.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": op.csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ name: "secrets-tools" }),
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

const clock = () => new Date();
const demoSecrets = () =>
  createSecretsService({
    sources: [demoSecretSource({ now: clock })],
    mapping: [{ ref: "*/*", entry: "{stack}/{kebab}" }],
    rotation: [
      { match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/rotate" },
      { match: "blog/*", rotateEveryDays: 90, runbook: null },
    ],
    clock,
  });

describe("secrets over HTTP with the demo source", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness({ secrets: demoSecrets() });
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  const lastAudit = async (tool: string) =>
    (await h.audits()).filter((a) => a.tool === tool).at(-1);

  it("GET /api/secrets answers every state worst first, audited", async () => {
    const res = await get(h, op, "/api/secrets");
    expect(res.status).toBe(200);
    const body = secretInventorySchema.parse(await res.json());
    expect(body.rows.map((r) => r.state)).toEqual([
      "overdue",
      "due",
      "unmanaged",
      "unmanaged",
      "unknown",
      "no-rule",
      "fresh",
    ]);
    expect(body.sources).toMatchObject([{ id: "secrets-demo", reachable: true }]);
    expect((await lastAudit("secrets.list"))?.outcome).toBe("succeeded");
  });

  it("GET /api/secrets?entity= answers one stack's rows, audited with the entity", async () => {
    const res = await get(h, op, `/api/secrets?entity=${enc("docker-example-02/blog")}`);
    expect(res.status).toBe(200);
    const body = secretInventorySchema.parse(await res.json());
    expect(body.rows.map((r) => r.name)).toEqual(["session-secret"]);
    expect((await lastAudit("secrets.entity"))?.target).toMatchObject({
      entity: "docker-example-02/blog",
    });
  });

  it("a bad entity is 400 secrets.bad_entity, audited as refused", async () => {
    const res = await get(h, op, "/api/secrets?entity=nothing");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "secrets.bad_entity",
    );
    expect((await lastAudit("secrets.entity"))?.outcome).toBe("refused");
  });

  it("the Inbox holds one secret.rotation-overdue item under When you can, opening the runbook", async () => {
    const list = inboxListSchema.parse(await (await get(h, op, "/api/inbox")).json());
    const items = list.groups
      .find((g) => g.group === "when-you-can")
      ?.items.filter((i) => i.kind === "secret.rotation-overdue");
    expect(items).toHaveLength(1);
    expect(items?.[0]).toMatchObject({
      title: "Secret db-password is overdue for rotation",
      action: { label: "Open the runbook", href: "https://example.internal/rotate" },
    });
  });

  it("list_secrets is offered over MCP and answers, audited with the key", async () => {
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).toContain("list_secrets");
    const out = await rpc(h, secret, "tools/call", { name: "list_secrets", arguments: {} });
    const r = out.result as {
      isError?: boolean;
      structuredContent?: { rows: { name: string; state: string }[] };
    };
    expect(r.isError).not.toBe(true);
    expect(r.structuredContent?.rows[0]).toMatchObject({ name: "db-password", state: "overdue" });
    expect((await h.audits()).filter((a) => a.tool === "list_secrets").at(-1)).toMatchObject({
      outcome: "succeeded",
      surface: "mcp",
    });
  });
});

describe("secrets without a source", () => {
  let h: Harness;
  let op: Operator;
  beforeAll(async () => {
    h = await startHarness();
    op = await operatorOf(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("answers an empty inventory with no sources", async () => {
    const body = secretInventorySchema.parse(await (await get(h, op, "/api/secrets")).json());
    expect(body).toMatchObject({ rows: [], sources: [] });
  });

  it("does not offer list_secrets over MCP", async () => {
    const secret = await mintKey(h, op);
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    expect(tools.map((t) => t.name)).not.toContain("list_secrets");
  });
});

describe("tools/list golden with a secret source", () => {
  let h: Harness;
  let secret = "";
  beforeAll(async () => {
    h = await startHarness({ secrets: demoSecrets() });
    secret = await mintKey(h, await operatorOf(h));
  });
  afterAll(async () => {
    await h.close();
  });

  it("adds list_secrets and nothing else to the default tool list", async () => {
    const tools = (await rpc(h, secret, "tools/list", {})).result?.tools as { name: string }[];
    const text = `${JSON.stringify(tools, null, 2)}\n`;
    if (process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, text);
    expect(JSON.parse(text)).toEqual(JSON.parse(readFileSync(GOLDEN, "utf8")));
    const base = (
      JSON.parse(readFileSync(join(dirname(GOLDEN), "mcp-tools-list.golden.json"), "utf8")) as {
        name: string;
      }[]
    ).filter(NO_KNOWLEDGE);
    expect(tools.map((t) => t.name).filter((n) => n !== "list_secrets")).toEqual(
      base.map((t) => t.name),
    );
  });
});
