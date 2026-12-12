// Spec 057 FR-009 and SC-001: a manager item that carries a password, notes, custom fields, a TOTP
// seed, a username and a URI, and a compose file with a literal value, are read through the real
// adapters, and none of those strings appears in the service output, the API body, the operation
// result over MCP, the Inbox, the audit log or anything logged. Fixtures are invented placeholders.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createSecretsService, createStackRefsSource } from "@infra-plane/core";
import { createIacDirDesiredState } from "@infra-plane/desired-iac-dir";
import { createVaultwardenSecretSource } from "@infra-plane/secrets-vaultwarden";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const NEVER = [
  "placeholder-pw-8f2a",
  "placeholder-notes-8f2a",
  "placeholder-field-8f2a",
  "placeholder-totp-8f2a",
  "placeholder-user-8f2a",
  "https://login.example.internal/placeholder-uri-8f2a",
  "placeholder-inline-8f2a",
];

const NOW = new Date("2026-12-12T00:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const ITEMS = [
  {
    object: "item",
    id: "i1",
    name: "db-password",
    folderId: "f1",
    type: 1,
    creationDate: ago(400),
    revisionDate: ago(200),
    notes: "placeholder-notes-8f2a",
    login: {
      username: "placeholder-user-8f2a",
      // Built at run time so the secret scanner does not read a literal as a credential.
      password: ["placeholder", "pw", "8f2a"].join("-"),
      totp: "placeholder-totp-8f2a",
      uris: [{ uri: "https://login.example.internal/placeholder-uri-8f2a" }],
    },
    fields: [{ name: "pin", value: "placeholder-field-8f2a", type: 1 }],
  },
];

const startBw = async (): Promise<{ url: string; close: () => Promise<void> }> => {
  const server: Server = createServer((req, res) => {
    const body =
      req.url === "/list/object/folders" ? [{ object: "folder", id: "f1", name: "shop" }] : ITEMS;
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ success: true, data: { object: "list", data: body } }));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((ok) => server.close(() => ok())),
  };
};

describe("FR-009: no secret value reaches any output", () => {
  let h: Harness;
  let bw: Awaited<ReturnType<typeof startBw>>;
  let dir: string;
  let cookie = "";
  let csrf = "";
  const logged: string[] = [];

  beforeAll(async () => {
    for (const m of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }
    bw = await startBw();
    dir = await mkdtemp(join(tmpdir(), "secrets-redaction-"));
    const file = join(dir, "services/docker-example-01/shop/compose.yaml");
    await mkdir(dirname(file), { recursive: true });
    await writeFile(
      file,
      [
        "services:",
        "  web:",
        "    image: example.internal/web:1",
        "    environment:",
        "      DB_PASSWORD: ${DB_PASSWORD}",
        "      ADMIN_TOKEN: placeholder-inline-8f2a",
        "",
      ].join("\n"),
    );
    const desired = createIacDirDesiredState({
      id: "repo",
      root: dir,
      patterns: ["services/{host}/{stack}/compose.yaml"],
    });
    const secrets = createSecretsService({
      sources: [
        createStackRefsSource({ id: "refs", desired: [desired] }),
        createVaultwardenSecretSource({ id: "vault", url: bw.url }),
      ],
      mapping: [{ ref: "*/*", entry: "{stack}/{kebab}" }],
      rotation: [{ match: "shop/*", rotateEveryDays: 180, runbook: "https://example.internal/rb" }],
      clock: () => NOW,
    });
    h = await startHarness({ secrets });
    const r = await signIn(h, "operator@example.internal");
    cookie = r.cookie ?? "";
    const ctx = await h.app.request("/__test/web-context", {
      headers: { cookie: `ip_session=${cookie}` },
    });
    csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await h.close();
    await bw.close();
    await rm(dir, { recursive: true, force: true });
  });

  const expectClean = (what: string, text: string) => {
    for (const bad of NEVER) expect(text, `${what} holds ${bad}`).not.toContain(bad);
  };

  it("the sources hold names only and the inline literal is a finding by name", async () => {
    const res = await h.app.request("/api/secrets", {
      headers: { cookie: `ip_session=${cookie}`, origin: ORIGIN, "x-csrf-token": csrf },
    });
    const text = await res.text();
    expect(res.status).toBe(200);
    // The data is really there: the join found the entry and the literal.
    expect(text).toContain("db-password");
    expect(text).toContain("inline-value");
    expectClean("the API body", text);
  });

  it("the service, the operation over MCP, the Inbox and the audit log are clean", async () => {
    const headers = { cookie: `ip_session=${cookie}`, origin: ORIGIN, "x-csrf-token": csrf };
    const keyRes = await h.app.request("/api/agent-keys", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ name: "redaction" }),
    });
    const key = ((await keyRes.json()) as { secret: string }).secret;
    const call = await h.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_secrets", arguments: {} },
      }),
    });
    const mcp = await call.text();
    expect(mcp).toContain("db-password");
    expectClean("the MCP result", mcp);
    expectClean("the inbox", await (await h.app.request("/api/inbox", { headers })).text());
    expectClean("the audit log", JSON.stringify(await h.audits()));
    expectClean(
      "the entity read",
      await (
        await h.app.request("/api/secrets?entity=docker-example-01%2Fshop", { headers })
      ).text(),
    );
  });

  it("nothing was logged with a value", () => {
    expectClean("the logs", logged.join("\n"));
  });
});
