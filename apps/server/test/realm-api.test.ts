// Spec 125 D5: GET /api/realm shows each variable and section with its source, operator only,
// and no secret value anywhere in the response or the audit entry.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { realmViewSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

const manifest = [
  "version: 1",
  "settings:",
  "  IP_AUTHZ: cedar",
  "  IP_AUDIT_READ_WINDOW_SEC: 0",
  "backupSubjects:",
  "  services: [{ name: db }]",
  "authzBindings:",
  "  - { principal: { kind: user, id: fake-viewer }, role: viewer, scope: all }",
  "",
].join("\n");

let h: Harness;
const sessions: Record<string, { cookie: string; csrf: string }> = {};

const open = async (user: string): Promise<void> => {
  const cookie = (await signIn(h, `${user}@example.internal`)).cookie ?? "";
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${cookie}` },
  });
  sessions[user] = { cookie, csrf: ((await ctx.json()) as { csrfToken: string }).csrfToken };
};

const get = (user: string, path: string) =>
  h.app.request(path, {
    headers: { cookie: `ip_session=${sessions[user]?.cookie}`, origin: ORIGIN },
  });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "realm-api-"));
  const file = join(dir, "realm.yaml");
  writeFileSync(file, manifest);
  h = await startHarness({ configEnv: { IP_REALM_FILE: file } });
  await open("operator");
  await open("viewer");
});
afterAll(() => h.close());

describe("/api/realm", () => {
  it("shows sources and secrets by presence, never a value", async () => {
    const res = await get("operator", "/api/realm");
    expect(res.status).toBe(200);
    const text = await res.text();
    const view = realmViewSchema.parse(JSON.parse(text));
    expect(view.manifest).toMatch(/realm\.yaml$/);
    expect(view.sections.find((s) => s.section === "backupSubjects")?.source).toBe("realm");
    expect(view.sections.find((s) => s.section === "drills")?.source).toBe("default");
    expect(view.variables.find((v) => v.name === "IP_AUTHZ")).toMatchObject({
      source: "realm",
      value: "cedar",
    });
    expect(view.variables.find((v) => v.name === "IP_SESSION_SECRET")).toMatchObject({
      secret: true,
      state: "set",
    });
    expect(text).not.toContain("test-session-secret");
    expect(text).not.toContain("postgres://unused");
    const entries = await h.audits();
    const entry = entries.find((e) => e.tool === "realm.view");
    expect(entry?.kind).toBe("read");
    expect(JSON.stringify(entries)).not.toContain("test-session-secret");
  });

  it("is operator only: a viewer gets 403", async () => {
    const res = await get("viewer", "/api/realm");
    expect(res.status).toBe(403);
  });
});
