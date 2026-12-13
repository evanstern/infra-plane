// Spec 121 T002: /api/wikis over HTTP, and the docs tools reaching a configured wiki. The wikis
// file and the wiki folders are temporary; nothing here names a site.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { wikiListSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const tmp = mkdtempSync(join(tmpdir(), "wikis-api-"));

const note = (name: string, text: string) =>
  [
    "---",
    `name: ${name}`,
    `title: ${name} title`,
    `description: About ${name}.`,
    "kind: concept",
    "page: null",
    "related: []",
    "---",
    "",
    `# ${name}`,
    "",
    text,
  ].join("\n");

const makeWiki = (dir: string, noteName: string, text: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "INDEX.md"),
    `# Index\n\nStart at [[${noteName}]].\n\n## All\n\n- [[${noteName}]] — ${noteName}.\n`,
  );
  writeFileSync(join(dir, `${noteName}.md`), note(noteName, text));
};

const labDir = join(tmp, "lab");
const extraDir = join(tmp, "extra");
const goneDir = join(tmp, "gone");
makeWiki(labDir, "boot-order", "Start storage first, then the hypervisor.");
makeWiki(extraDir, "backups", "Backups run at night.");

const filePath = join(tmp, "wikis.yaml");
writeFileSync(
  filePath,
  [
    "wikis:",
    "  - name: lab-wiki",
    "    label: Lab wiki",
    "    adapter: folder",
    `    path: ${labDir}`,
    "    version: { basis: fixed, value: lab-1 }",
    "  - name: broken-wiki",
    "    label: Broken wiki",
    "    adapter: folder",
    `    path: ${goneDir}`,
    "    version: { basis: mtime }",
  ].join("\n"),
);

let h: Harness;
let cookie = "";
let csrf = "";
let secret = "";

const call = (method: string, path: string, json?: unknown) =>
  h.app.request(path, {
    method,
    headers: {
      cookie: `ip_session=${cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

let rpcId = 0;
const tool = async (name: string, args: Record<string, unknown>) => {
  const res = await h.app.request("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  return (await res.json()) as {
    result?: { isError?: boolean; structuredContent?: Record<string, unknown> };
  };
};

const putBody = (expectedVersion: number | null, over: object = {}) => ({
  expectedVersion,
  label: "Extra wiki",
  adapter: "folder",
  path: extraDir,
  version: { basis: "fixed", value: "x-1" },
  ...over,
});

beforeAll(async () => {
  h = await startHarness({
    configEnv: { IP_APP_DOCS: "on", IP_APP_VERSION: "9.9.9", IP_WIKIS_FILE: filePath },
  });
  const r = await signIn(h, "operator@example.internal");
  cookie = r.cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  const key = await call("POST", "/api/agent-keys", { name: "wikis" });
  secret = ((await key.json()) as { secret: string }).secret;
});
afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

const list = async () => wikiListSchema.parse(await (await call("GET", "/api/wikis")).json());

describe("/api/wikis", () => {
  it("lists the bundled wiki and the file's wikis; an unreadable folder carries its problem", async () => {
    const { wikis } = await list();
    expect(wikis.map((w) => [w.name, w.origin, w.status])).toEqual([
      ["app-docs", "bundled", "ok"],
      ["broken-wiki", "file", "unreadable"],
      ["lab-wiki", "file", "ok"],
    ]);
    const lab = wikis.find((w) => w.name === "lab-wiki");
    expect(lab).toMatchObject({ notes: 1, version: "lab-1", path: labDir, recordVersion: null });
    expect(wikis.find((w) => w.name === "broken-wiki")?.problems[0]?.message).toContain(
      "cannot read the wiki folder",
    );
  });

  it("the docs tools read the file's wiki and cite it with its label and version", async () => {
    const res = await tool("docs_read", { note: "boot-order", wiki: "lab-wiki" });
    expect(res.result?.structuredContent).toMatchObject({
      wiki: "lab-wiki",
      label: "Lab wiki",
      version: "lab-1",
    });
    const index = await tool("docs_index", { wiki: "lab-wiki" });
    const listed = (index.result?.structuredContent?.wikis ?? []) as { name: string }[];
    const names = listed.map((w) => w.name);
    expect(names).toEqual(expect.arrayContaining(["app-docs", "lab-wiki"]));
    expect(names).not.toContain("broken-wiki");
  });

  it("creates an app wiki, serves it on the next call, and drops it on remove", async () => {
    const res = await call("PUT", "/api/wikis/extra-wiki", putBody(null));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      name: "extra-wiki",
      origin: "app",
      status: "ok",
      version: "x-1",
      recordVersion: 1,
    });
    const read = await tool("docs_read", { note: "backups", wiki: "extra-wiki" });
    expect(read.result?.structuredContent).toMatchObject({ wiki: "extra-wiki", version: "x-1" });
    expect((await call("DELETE", "/api/wikis/extra-wiki")).status).toBe(200);
    const after = await tool("docs_read", { note: "backups", wiki: "extra-wiki" });
    expect(after.result?.isError).toBe(true);
    expect((await list()).wikis.map((w) => w.name)).not.toContain("extra-wiki");
  });

  it("a record overrides a file wiki and can disable it; remove brings the file's entry back", async () => {
    const off = await call("PUT", "/api/wikis/lab-wiki", { expectedVersion: null, enabled: false });
    expect(await off.json()).toMatchObject({
      status: "disabled",
      origin: "file",
      recordVersion: 1,
    });
    expect(
      (await tool("docs_read", { note: "boot-order", wiki: "lab-wiki" })).result?.isError,
    ).toBe(true);
    const back = await call("DELETE", "/api/wikis/lab-wiki");
    expect(await back.json()).toMatchObject({
      removed: { enabled: false },
      wiki: { status: "ok", recordVersion: null },
    });
    expect(
      (await tool("docs_read", { note: "boot-order", wiki: "lab-wiki" })).result?.isError,
    ).not.toBe(true);
  });

  it("a stale or repeated create is 409 wiki.conflict with the stored wiki in details", async () => {
    expect((await call("PUT", "/api/wikis/extra-wiki", putBody(null))).status).toBe(200);
    const res = await call("PUT", "/api/wikis/extra-wiki", putBody(null));
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      error: { code: string; details: { current: { recordVersion: number } } };
    };
    expect(body.error.code).toBe("wiki.conflict");
    expect(body.error.details.current.recordVersion).toBeGreaterThanOrEqual(1);
    expect((await call("PUT", "/api/wikis/extra-wiki", putBody(7))).status).toBe(409);
    expect((await call("DELETE", "/api/wikis/extra-wiki", { expectedVersion: 7 })).status).toBe(
      409,
    );
    await call("DELETE", "/api/wikis/extra-wiki");
  });

  it("refuses bad input as 400 and an unknown wiki as 404", async () => {
    expect((await call("PUT", "/api/wikis/app-docs", putBody(null))).status).toBe(400);
    expect((await call("PUT", "/api/wikis/Bad_Name", putBody(null))).status).toBe(400);
    expect(
      (await call("PUT", "/api/wikis/extra-wiki", putBody(null, { path: "rel" }))).status,
    ).toBe(400);
    expect(
      (await call("PUT", "/api/wikis/extra-wiki", putBody(null, { surprise: 1 }))).status,
    ).toBe(400);
    // An app wiki must be complete.
    expect(
      (await call("PUT", "/api/wikis/extra-wiki", { expectedVersion: null, label: "Only" })).status,
    ).toBe(400);
    expect((await call("DELETE", "/api/wikis/never-there")).status).toBe(404);
  });

  it("an app wiki with an unreadable folder is saved and listed with its problem", async () => {
    const res = await call("PUT", "/api/wikis/ghost-wiki", putBody(null, { path: goneDir }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "unreadable", notes: 0 });
    await call("DELETE", "/api/wikis/ghost-wiki");
  });

  it("writes one audit entry per call, naming the wiki and never the fields", async () => {
    await call("PUT", "/api/wikis/extra-wiki", putBody(null));
    await call("DELETE", "/api/wikis/extra-wiki");
    const audit = await (await call("GET", "/api/audit?limit=200")).json();
    const text = JSON.stringify(audit);
    expect(text).toContain("wikis.set");
    expect(text).toContain("wikis.remove");
    expect(text).not.toContain(extraDir);
  });

  it("is refused without a session", async () => {
    const res = await h.app.request("/api/wikis", { headers: { origin: ORIGIN } });
    expect(res.status).toBe(401);
  });
});
