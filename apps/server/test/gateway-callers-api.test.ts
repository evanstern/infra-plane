// Spec 180: GET /api/gateway-callers shows whether OAuth callers and delegation are on, owner only,
// and carries no key, secret or token.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gatewayCallerAuthStatusSchema } from "@infra-plane/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";

let h: Harness;
const sessions: Record<string, { cookie: string }> = {};

const get = (user: string, path: string) =>
  h.app.request(path, {
    headers: { cookie: `ip_session=${sessions[user]?.cookie}`, origin: ORIGIN },
  });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "gateway-callers-"));
  const file = join(dir, "realm.yaml");
  writeFileSync(
    file,
    [
      "version: 1",
      "settings:",
      "  IP_AUTHZ: cedar",
      "  IP_AUDIT_READ_WINDOW_SEC: 0",
      "backupSubjects:",
      "  services: [{ name: db }]",
      "authzBindings:",
      "  - { principal: { kind: user, id: fake-viewer }, role: viewer, scope: all }",
      "",
    ].join("\n"),
  );
  h = await startHarness({ configEnv: { IP_REALM_FILE: file } });
  for (const user of ["operator", "viewer"]) {
    sessions[user] = { cookie: (await signIn(h, `${user}@example.internal`)).cookie ?? "" };
  }
});
afterAll(() => h.close());

describe("/api/gateway-callers", () => {
  it("reads everything off by default", async () => {
    const res = await get("operator", "/api/gateway-callers");
    expect(res.status).toBe(200);
    const view = gatewayCallerAuthStatusSchema.parse(await res.json());
    expect(view.oauth.enabled).toBe(false);
    expect(view.delegation.adapters).toEqual([]);
    const entry = (await h.audits()).find((e) => e.tool === "gateway.callers.view");
    expect(entry?.kind).toBe("read");
  });

  it("is operator only: a viewer gets 403", async () => {
    expect((await get("viewer", "/api/gateway-callers")).status).toBe(403);
  });
});
