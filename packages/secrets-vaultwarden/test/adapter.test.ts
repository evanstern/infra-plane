import { PortError } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVaultwardenSecretSource } from "../src/index.js";
import {
  type BwFixture,
  FIXTURE_SECRET_STRINGS,
  startBwFixture,
} from "./fixtures/bw-serve-fixture.js";

const deadline = () => new Date(Date.now() + 5000);

describe("secrets-vaultwarden", () => {
  let fx: BwFixture;
  beforeAll(async () => {
    fx = await startBwFixture();
  });
  afterAll(() => fx.close());

  const make = () => createVaultwardenSecretSource({ id: "vault-example", url: fx.url });

  it("describes itself as a manager only", () => {
    expect(make().describe()).toEqual({
      id: "vault-example",
      kind: "vaultwarden",
      roles: ["manager"],
    });
  });

  it("maps items to name, folder and times, and nothing else", async () => {
    const l = await make().list(deadline());
    expect(l.references).toEqual([]);
    expect(l.secrets).toEqual([
      {
        sourceId: "vault-example",
        name: "db-password",
        folder: "shop",
        createdAt: "2026-01-01T00:00:00.000Z",
        revisedAt: "2026-06-01T00:00:00.000Z",
      },
      {
        sourceId: "vault-example",
        name: "api-token",
        folder: null,
        createdAt: "2026-02-01T00:00:00.000Z",
        revisedAt: "2026-02-02T00:00:00.000Z",
      },
      {
        sourceId: "vault-example",
        name: "orphan-folder-item",
        folder: null,
        createdAt: null,
        revisedAt: null,
      },
    ]);
  });

  it("reports an item without a name as an issue, without its content", async () => {
    const l = await make().list(deadline());
    expect(l.issues).toEqual([{ code: "partial", message: "1 item without a name was skipped" }]);
  });

  it("reads only the two list routes, with GET", async () => {
    fx.requests.length = 0;
    await make().list(deadline());
    expect(fx.requests.sort()).toEqual(["GET /list/object/folders", "GET /list/object/items"]);
  });

  it("never lets a password, note, field, TOTP, username or URI out, in output or errors", async () => {
    const out = JSON.stringify(await make().list(deadline()));
    for (const s of FIXTURE_SECRET_STRINGS) expect(out).not.toContain(s);
    // A body that is not the expected shape: the error text must not echo it.
    fx.respondWith(
      200,
      JSON.stringify({ success: true, data: { password: FIXTURE_SECRET_STRINGS[0] } }),
    );
    const err = await make()
      .list(deadline())
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Invalid");
    expect(JSON.stringify([(err as Error).message, String(err)])).not.toContain(
      FIXTURE_SECRET_STRINGS[0],
    );
  });

  it("maps a locked vault (success false) and a 5xx to Unreachable, 401 to Forbidden", async () => {
    fx.respondWith(200, JSON.stringify({ success: false, message: "Vault is locked." }));
    await expect(make().list(deadline())).rejects.toMatchObject({ code: "Unreachable" });
    fx.respondWith(503, "");
    await expect(make().list(deadline())).rejects.toMatchObject({ code: "Unreachable" });
    fx.respondWith(401, "");
    await expect(make().list(deadline())).rejects.toMatchObject({ code: "Forbidden" });
    fx.respondWith(404, "");
    await expect(make().list(deadline())).rejects.toMatchObject({ code: "Invalid" });
  });
});
