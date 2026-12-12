// Spec 082: re-scan (joined, fresh session), declared shares layered over the file, merged by name,
// permission reasons, operator-only edits and the edge cases.
import { describe, expect, it } from "vitest";
import { createStorageService } from "../src/app/storage/service.js";
import type { Actor } from "../src/domain/audit.js";
import type { StorageAccessMode, StorageShare } from "../src/ports/storage.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubStorage, type StubStorage } from "./support/stub-storage.js";

const operator: Actor = {
  kind: "operator",
  subject: "op-1",
  issuer: "https://issuer.example.internal",
};
const agent = { kind: "agent", keyId: "key-1" } as unknown as Actor;
const T0 = Date.parse("2026-12-12T10:00:00Z");

const share = (name: string, used: number): StorageShare => ({
  name,
  volumeId: null,
  protocols: ["nfs"],
  usedBytes: used,
  quotaBytes: null,
  at: new Date(T0),
});

interface Tuned extends StubStorage {
  mode: StorageAccessMode | null;
  refreshes: number;
  gate: Promise<void> | null;
}

const nas = (shares: StorageShare[], mode: StorageAccessMode | null): Tuned => {
  const s = createStubStorage("nas-a", { shares }) as Tuned;
  s.mode = mode;
  s.refreshes = 0;
  s.gate = null;
  s.accessMode = () => s.mode;
  s.account = () => "infra-plane-ro";
  s.refresh = async () => {
    s.refreshes += 1;
  };
  const list = s.listShares;
  s.listShares = async (d) => {
    if (s.gate) await s.gate;
    return list(d);
  };
  return s;
};

const setup = (port: Tuned, declared: { instance: string; name: string; note?: string }[] = []) => {
  let now = T0;
  const store = createMiniStore();
  const svc = createStorageService({
    clock: () => new Date(now),
    store,
    instances: [port],
    declaredShares: declared,
    intervalMs: 60_000,
    setTimer: () => ({}),
    clearTimer: () => undefined,
  });
  return {
    svc,
    store,
    advance: (ms: number) => {
      now += ms;
    },
  };
};

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "none";
  } catch (e) {
    return (e as { code?: string }).code ?? "other";
  }
};

describe("re-scan", () => {
  it("picks up a change, signs in again first, and records the scan time", async () => {
    const port = nas([share("media", 10)], "fileStation");
    const { svc, advance } = setup(port);
    await svc.refreshNow();
    expect(port.refreshes).toBe(0);
    port.shares = [share("media", 99), share("evan", 5)];
    advance(30_000);
    const out = await svc.rescan("nas-a");
    expect(port.refreshes).toBe(1);
    expect(out.instances[0]?.lastScanAt).toBe(new Date(T0 + 30_000).toISOString());
    const list = await svc.shares();
    expect(list.map((s) => [s.name, s.usedBytes])).toEqual([
      ["media", 99],
      ["evan", 5],
    ]);
  });

  it("joins a scan that is running instead of starting another", async () => {
    const port = nas([share("media", 10)], "admin");
    const { svc } = setup(port);
    let release: () => void = () => undefined;
    port.gate = new Promise<void>((r) => {
      release = r;
    });
    const a = svc.rescan("nas-a");
    const b = svc.rescan();
    release();
    await Promise.all([a, b]);
    expect(port.reads).toBe(1);
    expect(port.refreshes).toBe(1);
  });

  it("refuses an unknown instance, and keeps the last list when the instance is down", async () => {
    const port = nas([share("media", 10)], "admin");
    const { svc } = setup(port);
    expect(await code(svc.rescan("nope"))).toBe("storage.unknown_instance");
    await svc.refreshNow();
    port.failWith = "Unreachable";
    await svc.rescan("nas-a");
    const view = await svc.instanceShares("nas-a");
    expect(view.stale).toBe(true);
    expect(view.instance.error).toBe("Unreachable");
    expect(view.entries.map((e) => e.name)).toEqual(["media"]);
  });
});

describe("declared shares", () => {
  it("shows a declared share the account cannot read with the reason and the fix", async () => {
    const port = nas([share("media", 10)], "fileStation");
    port.permissionFix = (n) => `grant read on ${n}`;
    const { svc } = setup(port, [{ instance: "nas-a", name: "downloads", note: "expected" }]);
    await svc.refreshNow();
    const view = await svc.instanceShares("nas-a");
    expect(view.note).toBe("Only shares this account can read are listed.");
    const hidden = view.entries.find((e) => e.name === "downloads");
    expect(hidden).toMatchObject({ visibility: "not-visible", declared: "file", note: "expected" });
    expect(hidden?.reason?.code).toBe("no-read-access");
    expect(hidden?.reason?.summary).toContain("infra-plane-ro");
    expect(hidden?.reason?.fix).toBe("grant read on downloads");
    expect(view.instance.hiddenCount).toBe(1);
    expect(view.instance.accessMode).toBe("fileStation");
  });

  it("calls a name missing from an admin list not-found, and an unread instance not-scanned", async () => {
    const port = nas([share("media", 10)], "admin");
    const { svc } = setup(port, [{ instance: "nas-a", name: "typo" }]);
    expect((await svc.instanceShares("nas-a")).entries[0]?.reason?.code).toBe("not-scanned");
    await svc.refreshNow();
    expect(
      (await svc.instanceShares("nas-a")).entries.find((e) => e.name === "typo")?.reason?.code,
    ).toBe("not-found");
  });

  it("shows it once, as a normal share, when it appears (merged by name)", async () => {
    const port = nas([share("media", 10)], "fileStation");
    const { svc } = setup(port, [{ instance: "nas-a", name: "downloads" }]);
    await svc.refreshNow();
    port.shares = [share("media", 10), share("downloads", 7)];
    await svc.rescan("nas-a");
    const entries = (await svc.instanceShares("nas-a")).entries;
    expect(entries.filter((e) => e.name === "downloads")).toHaveLength(1);
    expect(entries.find((e) => e.name === "downloads")).toMatchObject({
      visibility: "visible",
      declared: "file",
      reason: null,
    });
    expect((await svc.instanceShares("nas-a")).instance.hiddenCount).toBe(0);
  });

  it("adds, lists and removes an app declaration; only an operator may", async () => {
    const port = nas([share("media", 10)], "fileStation");
    const { svc } = setup(port);
    await svc.refreshNow();
    expect(await code(svc.declareShare(agent, "nas-a", { name: "x" }))).toBe("not-operator");
    const entry = await svc.declareShare(operator, "nas-a", { name: "downloads", note: "n" });
    expect(entry).toMatchObject({
      declared: "app",
      visibility: "not-visible",
      note: "n",
      version: 1,
    });
    expect(svc.instances()[0]?.hiddenCount).toBe(1);
    expect(await code(svc.declareShare(operator, "nas-a", { name: "a/b" }))).toBe(
      "storage.bad_share",
    );
    expect(await code(svc.removeDeclaredShare(agent, "nas-a", "downloads"))).toBe("not-operator");
    await svc.removeDeclaredShare(operator, "nas-a", "downloads");
    expect((await svc.instanceShares("nas-a")).entries.map((e) => e.name)).toEqual(["media"]);
    expect(await code(svc.removeDeclaredShare(operator, "nas-a", "downloads"))).toBe(
      "storage.unknown_share",
    );
    // Declared again after a remove: the tombstone is overwritten.
    const again = await svc.declareShare(operator, "nas-a", { name: "downloads" });
    expect(again.version).toBe(3);
  });

  it("refuses to remove a file declaration but disables and re-enables it", async () => {
    const port = nas([share("media", 10)], "fileStation");
    const { svc } = setup(port, [{ instance: "nas-a", name: "downloads" }]);
    await svc.refreshNow();
    expect(await code(svc.removeDeclaredShare(operator, "nas-a", "downloads"))).toBe(
      "storage.share_from_file",
    );
    const off = await svc.declareShare(operator, "nas-a", { name: "downloads", disabled: true });
    expect(off).toMatchObject({ declared: "file", disabled: true, reason: null });
    expect(svc.instances()[0]?.hiddenCount).toBe(0);
    const on = await svc.declareShare(operator, "nas-a", { name: "downloads", disabled: false });
    expect(on.reason?.code).toBe("no-read-access");
  });

  it("refuses a declaration for an unknown instance", async () => {
    const { svc } = setup(nas([], "admin"));
    expect(await code(svc.declareShare(operator, "nope", { name: "x" }))).toBe(
      "storage.unknown_instance",
    );
  });
});
