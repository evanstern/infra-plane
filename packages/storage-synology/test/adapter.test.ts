import { PortError } from "@infra-plane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSynologyStorage } from "../src/index.js";
import {
  type DsmFixture,
  FIXTURE_PASSWORD,
  FIXTURE_USER,
  seedFsShares,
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

describe("login", () => {
  it("sends no session name, which DSM refuses to an account outside the administrators group", async () => {
    const p = make();
    await p.listVolumes(deadline());
    expect(fx.logins).toHaveLength(1);
    expect(fx.logins[0]).not.toHaveProperty("session");
  });

  it("sends no session name on logout", async () => {
    const p = make();
    await p.listVolumes(deadline());
    await p.dispose();
    expect(fx.logouts).toHaveLength(1);
    expect(fx.logouts[0]).not.toHaveProperty("session");
  });
});

describe("account outside the administrators group (spec 074)", () => {
  const nonAdmin = async (over: Parameters<typeof startDsmFixture>[0] = {}) => {
    await fx.close();
    fx = await startDsmFixture({ mode: "non-admin", ...over });
  };

  it("signs in, then reads volumes from the shares: id, name, capacity, unknown status", async () => {
    await nonAdmin();
    const volumes = await make().listVolumes(deadline());
    const by = Object.fromEntries(volumes.map((v) => [v.id, v]));
    expect(Object.keys(by).sort()).toEqual(["volume_1", "volume_2"]);
    expect(by.volume_1).toMatchObject({
      name: "Volume 1",
      status: "unknown",
      totalBytes: 100_000_000_000,
      usedBytes: 40_000_000_000,
    });
    expect(by.volume_2).toMatchObject({ name: "Volume 2", usedBytes: 10_000_000_000 });
  });

  it("keeps a share at /volume<n>/<name> and one on another mount, and drops the home", async () => {
    await nonAdmin();
    const shares = await make().listShares(deadline());
    const by = Object.fromEntries(shares.map((s) => [s.name, s]));
    expect(Object.keys(by).sort()).toEqual(["media", "scratch", "usb-backup"]);
    expect(by.media).toMatchObject({ volumeId: "volume_1", usedBytes: null, quotaBytes: null });
    expect(by.scratch?.volumeId).toBe("volume_2");
    expect(by["usb-backup"]?.volumeId).toBeNull();
  });

  it("declares no quotas once File Station is in use", async () => {
    await nonAdmin();
    const p = make();
    await p.listShares(deadline());
    expect(p.capabilities()).toEqual({ volumes: true, shares: true, quotas: false });
  });

  it("makes each admin call at most once per login, then reads File Station only", async () => {
    await nonAdmin();
    const p = make();
    for (let i = 0; i < 3; i++) {
      await p.listVolumes(deadline());
      await p.listShares(deadline());
    }
    expect(fx.calls.filter((c) => c === "SYNO.Storage.CGI.Storage.load_info")).toHaveLength(1);
    expect(fx.calls.filter((c) => c === "SYNO.Core.Share.list")).toHaveLength(0);
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(1);
    expect(fx.calls.filter((c) => c === "SYNO.FileStation.List.list_share")).toHaveLength(6);
  });

  it("tries the admin calls again after a new login", async () => {
    await nonAdmin();
    const p = make();
    await p.listVolumes(deadline());
    fx.expireSessionOnce();
    await p.listVolumes(deadline());
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(2);
    await p.listVolumes(deadline());
    expect(fx.calls.filter((c) => c === "SYNO.Storage.CGI.Storage.load_info")).toHaveLength(2);
  });

  it("switches on a 105 from the share list alone, and reads both lists from File Station after", async () => {
    const p = make();
    await p.listVolumes(deadline());
    fx.denyApi("SYNO.Core.Share");
    const shares = await p.listShares(deadline());
    expect(shares.map((s) => s.name).sort()).toEqual(["media", "scratch", "usb-backup"]);
    await p.listVolumes(deadline());
    await p.listShares(deadline());
    expect(fx.calls.filter((c) => c === "SYNO.Core.Share.list")).toHaveLength(1);
    expect(fx.calls.filter((c) => c === "SYNO.Storage.CGI.Storage.load_info")).toHaveLength(2);
  });

  it("never lets use fall below zero, and leaves a malformed number null", async () => {
    await nonAdmin({
      fsShares: [
        { name: "media", real_path: "/volume1/media", totalspace: 10, freespace: 20 },
        { name: "bad", real_path: "/volume2/bad", totalspace: "x" as never, freespace: 1 },
      ],
    });
    const by = Object.fromEntries((await make().listVolumes(deadline())).map((v) => [v.id, v]));
    expect(by.volume_1).toMatchObject({ totalBytes: 10, usedBytes: 0 });
    expect(by.volume_2).toMatchObject({ totalBytes: null, usedBytes: null });
  });

  it("is Forbidden, naming the instance and the code, when File Station refuses too", async () => {
    await nonAdmin();
    fx.failWith(105);
    const err = (await make()
      .listShares(deadline())
      .then(
        () => null,
        (e: unknown) => e,
      )) as PortError;
    expect(err.code).toBe("Forbidden");
    expect(err.message).toContain("nas-example");
    expect(err.message).toContain("105");
  });

  it("is Forbidden when the account can read no shared folder, not an empty list", async () => {
    await nonAdmin({ fsShares: [] });
    const p = make();
    expect(await codeOf(p.listShares(deadline()))).toBe("Forbidden");
    expect(await codeOf(p.listVolumes(deadline()))).toBe("Forbidden");
  });

  it("keeps any other DSM error on an admin call as Invalid, with no switch", async () => {
    fx.failWith(117);
    expect(await codeOf(make().listShares(deadline()))).toBe("Invalid");
  });

  it("makes only the calls of the read-only set, File Station included", async () => {
    await nonAdmin();
    const p = make();
    await p.listVolumes(deadline());
    await p.listShares(deadline());
    await p.dispose();
    const allowed = new Set([
      "SYNO.API.Auth.login",
      "SYNO.API.Auth.logout",
      "SYNO.Storage.CGI.Storage.load_info",
      "SYNO.Core.Share.list",
      "SYNO.FileStation.List.list_share",
    ]);
    for (const c of fx.calls) expect(allowed.has(c)).toBe(true);
  });

  it("never puts the password or the session id in a URL or a message", async () => {
    await nonAdmin();
    const p = make();
    await p.listShares(deadline());
    for (const u of fx.urls) {
      expect(u).not.toContain(FIXTURE_PASSWORD);
      expect(u).not.toMatch(/sid-\d/);
    }
    fx.failWith(105);
    const err = (await p.listShares(deadline()).then(
      () => null,
      (e: unknown) => e,
    )) as PortError;
    expect(err.message).not.toContain(FIXTURE_PASSWORD);
    expect(err.message).not.toMatch(/sid-\d/);
  });
});

describe("spec 082: a permission granted after the first read", () => {
  const nonAdminWith = async (fsShares: ReturnType<typeof seedFsShares>) => {
    await fx.close();
    fx = await startDsmFixture({ mode: "non-admin", fsShares });
  };

  it("reports the mode of the last read, the account and the fix steps", async () => {
    await nonAdminWith(seedFsShares());
    const p = make();
    expect(p.accessMode?.()).toBeNull();
    await p.listShares(deadline());
    expect(p.accessMode?.()).toBe("fileStation");
    expect(p.account?.()).toBe(FIXTURE_USER);
    const fix = p.permissionFix?.("downloads") ?? "";
    expect(fix).toContain("downloads");
    expect(fix).toContain(FIXTURE_USER);
    expect(fix).toContain("Read only");
    expect(fix).not.toContain(FIXTURE_PASSWORD);
    await fx.close();
    fx = await startDsmFixture();
    const admin = make();
    await admin.listShares(deadline());
    expect(admin.accessMode?.()).toBe("admin");
  });

  it("sees a share added to the account's rights only after refresh signs in again", async () => {
    const list = seedFsShares();
    await nonAdminWith(list);
    const p = make();
    const first = await p.listShares(deadline());
    expect(first.map((s) => s.name)).not.toContain("downloads");
    list.push({ name: "downloads", real_path: "/volume1/downloads", totalspace: 10, freespace: 5 });
    // The same session is reused: one login so far.
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(1);
    await p.refresh?.();
    expect(fx.logouts).toHaveLength(1);
    const second = await p.listShares(deadline());
    expect(second.map((s) => s.name)).toContain("downloads");
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(2);
  });

  it("signs in again once the session is older than its maximum age", async () => {
    const p = make({ sessionMaxAgeMs: 1 });
    await p.listVolumes(deadline());
    await new Promise((r) => setTimeout(r, 10));
    await p.listVolumes(deadline());
    expect(fx.calls.filter((c) => c === "SYNO.API.Auth.login")).toHaveLength(2);
    expect(fx.logouts).toHaveLength(1);
  });
});
