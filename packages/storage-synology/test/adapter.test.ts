import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSynologyStorage } from "../src/index.js";
import {
  type DsmFixture,
  FIXTURE_PASSWORD,
  FIXTURE_USER,
  startDsmFixture,
} from "./fixtures/dsm-fixture-server.js";

let fx: DsmFixture;
beforeEach(async () => {
  fx = await startDsmFixture();
});
afterEach(async () => {
  await fx.close();
});

const deadline = () => new Date(Date.now() + 5000);
const make = (over: Partial<Parameters<typeof createSynologyStorage>[0]> = {}) =>
  createSynologyStorage({
    instance: "nas-example",
    baseUrl: fx.url,
    username: FIXTURE_USER,
    password: FIXTURE_PASSWORD,
    ...over,
  });
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return (err as PortError).code;
};

describe("mapping", () => {
  it("maps volumes: id, name, sizes as numbers, status from the closed set", async () => {
    const by = Object.fromEntries((await make().listVolumes(deadline())).map((v) => [v.id, v]));
    expect(by.volume_1).toMatchObject({
      name: "Volume 1",
      status: "normal",
      totalBytes: 100_000_000_000,
      usedBytes: 40_000_000_000,
    });
    expect(by.volume_2?.status).toBe("degraded");
    expect(by.volume_3?.status).toBe("unknown");
  });

  it("maps shares: volume from the path, quota and use from megabytes", async () => {
    const by = Object.fromEntries((await make().listShares(deadline())).map((s) => [s.name, s]));
    expect(by.media).toMatchObject({
      volumeId: "volume_1",
      quotaBytes: 30_000 * 1_048_576,
      usedBytes: 20_000 * 1_048_576,
    });
    expect(by.scratch?.quotaBytes).toBeNull();
    expect(by.scratch?.volumeId).toBe("volume_2");
  });

  it("gives a null volume for a share on a path no listed volume has", async () => {
    const by = Object.fromEntries((await make().listShares(deadline())).map((s) => [s.name, s]));
    expect(by.elsewhere?.volumeId).toBeNull();
  });

  it("declares all three capabilities and a kind of synology", () => {
    const p = make();
    expect(p.kind).toBe("synology");
    expect(p.capabilities()).toEqual({ volumes: true, shares: true, quotas: true });
  });

  it("refuses an instance name with a slash", () => {
    expect(() => make({ instance: "a/b" })).toThrow(PortError);
  });
});

describe("session", () => {
  it("logs in once and reuses the session for later calls", async () => {
    const p = make();
    await p.listVolumes(deadline());
    await p.listShares(deadline());
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(1);
  });

  it("logs in again once when the session has expired (DSM 119), then succeeds", async () => {
    const p = make();
    await p.listVolumes(deadline());
    fx.expireSessionOnce();
    await expect(p.listVolumes(deadline())).resolves.toHaveLength(3);
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(2);
  });

  it("gives up with Forbidden when the session is refused again after a re-login", async () => {
    const p = make();
    fx.failWith(119);
    expect(await codeOf(p.listVolumes(deadline()))).toBe("Forbidden");
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(2);
  });

  it("logs out on dispose", async () => {
    const p = make();
    await p.listVolumes(deadline());
    await p.dispose();
    expect(fx.calls).toContain("SYNO.API.Auth.logout");
  });

  it("does nothing on dispose when it never logged in", async () => {
    await make().dispose();
    expect(fx.calls).toEqual([]);
  });
});

describe("read-only", () => {
  it("calls only the login, the two list methods and the logout", async () => {
    const p = make();
    await p.listVolumes(deadline());
    await p.listShares(deadline());
    await p.dispose();
    const allowed = new Set([
      "SYNO.API.Auth.login",
      "SYNO.API.Auth.logout",
      "SYNO.Storage.CGI.Storage.load_info",
      "SYNO.Core.Share.list",
    ]);
    for (const c of fx.calls) expect(allowed.has(c)).toBe(true);
  });

  it("never puts the password in a request URL", async () => {
    const p = make();
    await p.listShares(deadline());
    for (const u of fx.urls) expect(u).not.toContain(FIXTURE_PASSWORD);
  });
});

describe("error mapping", () => {
  it("maps a refused login (DSM 400) to Forbidden without the password in the message", async () => {
    const err = await make({ password: "wrong-password-value" })
      .listVolumes(deadline())
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("Forbidden");
    expect((err as PortError).message).not.toContain("wrong-password-value");
  });

  it("maps DSM 105 (no permission) to Forbidden", async () => {
    fx.failWith(105);
    expect(await codeOf(make().listShares(deadline()))).toBe("Forbidden");
  });

  it("maps any other DSM error code to Invalid, naming the code", async () => {
    fx.failWith(117);
    const err = await make()
      .listVolumes(deadline())
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((err as PortError).code).toBe("Invalid");
    expect((err as PortError).message).toContain("117");
  });

  it("maps an HTTP 5xx to Unreachable, a 4xx to Invalid, and a non-JSON body to Invalid", async () => {
    fx.respondWith(503);
    expect(await codeOf(make().listVolumes(deadline()))).toBe("Unreachable");
    fx.respondWith(404);
    expect(await codeOf(make().listVolumes(deadline()))).toBe("Invalid");
    fx.respondWith(null);
    fx.garbage(true);
    expect(await codeOf(make().listVolumes(deadline()))).toBe("Invalid");
  });

  it("does not put the session id or the password in any message", async () => {
    fx.failWith(117);
    const err = (await make()
      .listVolumes(deadline())
      .then(
        () => null,
        (e: unknown) => e,
      )) as PortError;
    expect(err.message).not.toContain(FIXTURE_PASSWORD);
    expect(err.message).not.toMatch(/sid-\d/);
  });

  it("returns an empty list for an appliance with no volumes", async () => {
    await fx.close();
    fx = await startDsmFixture({ volumes: [] });
    expect(await make().listVolumes(deadline())).toEqual([]);
  });
});
