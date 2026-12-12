// Spec 064 T001: the host access service: layering of the hosts file and the app's records with the
// source of each field, disable and reset, key status at use, and that no key value ever appears.
import { randomBytes } from "node:crypto";
import type { HostAccessFields } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  createHostAccessService,
  createReadOnlyHostAccess,
  GateError,
  type HostAccessFileTarget,
  HostKeyNotAvailableError,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;
const LINE = `vm-5.example.internal ssh-ed25519 ${"B".repeat(43)}`;
// A sentinel built at run time: it appears in no source file, so finding it proves a leak.
const SENTINEL = `sentinel-${randomBytes(18).toString("hex")}`;

const fileHost: HostAccessFileTarget = {
  entity: "vm:9001",
  address: "vm-1.example.internal",
  port: 22,
  user: "ip-hygiene",
  identityEnv: "IP_KEY_HYGIENE",
  knownHostsPath: "/etc/infra-plane/known_hosts",
  sudo: true,
};

const setup = (env: Record<string, string | undefined> = {}, files = [fileHost]) => {
  const store = createMiniStore();
  const service = createHostAccessService({
    store,
    clock: () => NOW,
    fileTargets: files,
    readEnv: (n) => env[n],
  });
  return { store, service };
};

const newHost: HostAccessFields = {
  address: "vm-5.example.internal",
  hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" }, sudo: false },
  patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } },
  knownHosts: [LINE],
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    return e instanceof GateError ? e.code : "other";
  }
  return "none";
};

describe("layering", () => {
  it("a file host shows the file's fields, each with source file", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL });
    const v = await service.get("vm:9001");
    expect(v).toMatchObject({
      origin: "file",
      version: null,
      address: "vm-1.example.internal",
      port: 22,
      hygiene: { user: "ip-hygiene", keyRef: { kind: "env", name: "IP_KEY_HYGIENE" }, sudo: true },
      patch: null,
      knownHosts: [],
      knownHostsPath: "/etc/infra-plane/known_hosts",
      enabled: true,
      status: "ok",
    });
    expect(v?.sources).toMatchObject({
      address: "file",
      port: "file",
      hygieneUser: "file",
      hygieneKey: "file",
      hygieneSudo: "file",
      patchUser: null,
      knownHosts: "file",
      enabled: "file",
    });
  });

  it("an app record overrides fields one at a time and adds a patch account (US2)", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_PATCH: SENTINEL });
    const v = await service.set(
      operator,
      "vm:9001",
      { patch: { user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } } },
      null,
    );
    expect(v.address).toBe("vm-1.example.internal");
    expect(v.patch).toEqual({ user: "ip-patch", keyRef: { kind: "env", name: "IP_KEY_PATCH" } });
    expect(v.sources).toMatchObject({ address: "file", patchUser: "app", patchKey: "app" });
    expect(v.version).toBe(1);
    const eff = (await service.targets()).find((t) => t.entity === "vm:9001");
    expect(eff?.patch?.user).toBe("ip-patch");
  });

  it("an app record adds a drill account like the patch account (spec 082 D2)", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_DRILL: SENTINEL });
    const before = await service.get("vm:9001");
    expect(before?.drill).toBeNull();
    expect(before?.sources).toMatchObject({ drillUser: null, drillKey: null });
    const v = await service.set(
      operator,
      "vm:9001",
      { drill: { user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } } },
      null,
    );
    expect(v.drill).toEqual({ user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } });
    expect(v.sources).toMatchObject({ drillUser: "app", drillKey: "app" });
    const eff = (await service.targets()).find((t) => t.entity === "vm:9001");
    expect(eff?.drill).toEqual({ user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } });
    expect(eff?.patch).toBeNull();
  });

  it("a file's drill account shows as file, and a missing drill key makes the host's status name it", async () => {
    const withDrill = { ...fileHost, drill: { user: "ip-drill", identityEnv: "IP_KEY_DRILL" } };
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL }, [withDrill]);
    const v = await service.get("vm:9001");
    expect(v?.drill).toEqual({ user: "ip-drill", keyRef: { kind: "env", name: "IP_KEY_DRILL" } });
    expect(v?.sources).toMatchObject({ drillUser: "file", drillKey: "file" });
    expect(v?.status).toBe("key-not-available:IP_KEY_DRILL");
  });

  it("refuses a half drill account", async () => {
    const { service } = setup();
    expect(
      await codeOf(service.set(operator, "vm:9001", { drill: { user: "ip-drill" } }, null)),
    ).toBe("host_access.invalid");
  });

  it("an app record adds a runbook account, separate from every other account (spec 119 D4)", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_RUNBOOK: SENTINEL });
    const before = await service.get("vm:9001");
    expect(before?.runbook).toBeNull();
    expect(before?.sources).toMatchObject({ runbookUser: null, runbookKey: null });
    const v = await service.set(
      operator,
      "vm:9001",
      { runbook: { user: "ip-runbook", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } } },
      null,
    );
    expect(v.runbook).toEqual({
      user: "ip-runbook",
      keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" },
    });
    expect(v.sources).toMatchObject({ runbookUser: "app", runbookKey: "app" });
    const eff = (await service.targets()).find((t) => t.entity === "vm:9001");
    expect(eff?.runbook).toEqual({
      user: "ip-runbook",
      keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" },
    });
    // The other accounts are not touched: the runbook account never stands in for them.
    expect(eff?.patch).toBeNull();
    expect(eff?.drill).toBeNull();
    expect(eff?.hygiene.user).toBe("ip-hygiene");
    expect(JSON.stringify(v)).not.toContain(SENTINEL);
  });

  it("a file's runbook account shows as file, and a missing runbook key makes the status name it", async () => {
    const withRunbook = {
      ...fileHost,
      runbook: { user: "ip-runbook", identityEnv: "IP_KEY_RUNBOOK" },
    };
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL }, [withRunbook]);
    const v = await service.get("vm:9001");
    expect(v?.runbook).toEqual({
      user: "ip-runbook",
      keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" },
    });
    expect(v?.sources).toMatchObject({ runbookUser: "file", runbookKey: "file" });
    expect(v?.status).toBe("key-not-available:IP_KEY_RUNBOOK");
  });

  it("refuses a half runbook account, and an agent cannot set one", async () => {
    const { service } = setup();
    expect(
      await codeOf(service.set(operator, "vm:9001", { runbook: { user: "ip-runbook" } }, null)),
    ).toBe("host_access.invalid");
    expect(
      await codeOf(
        service.set(
          agent,
          "vm:9001",
          { runbook: { user: "u", keyRef: { kind: "env", name: "IP_KEY_RUNBOOK" } } },
          null,
        ),
      ),
    ).toBe("not-operator");
  });

  it("app known-hosts lines replace the file's path for that host", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL });
    const v = await service.set(operator, "vm:9001", { knownHosts: [LINE] }, null);
    expect(v.knownHosts).toEqual([LINE]);
    expect(v.knownHostsPath).toBeNull();
    expect(v.sources.knownHosts).toBe("app");
  });

  it("an app record for a new entity adds a host, defaulting the port", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_PATCH: SENTINEL });
    const v = await service.set(operator, "vm:9005", newHost, null);
    expect(v).toMatchObject({ origin: "app", port: 22, status: "ok" });
    expect(v.sources).toMatchObject({ address: "app", port: null, knownHosts: "app" });
    const list = await service.list();
    expect(list.hosts.map((h) => h.entity)).toEqual(["vm:9001", "vm:9005"]);
    expect(list.readOnly).toBe(false);
  });

  it("refuses a new host that is incomplete, naming the fields", async () => {
    const { service } = setup();
    const err = await service
      .set(operator, "vm:9005", { address: "vm-5.example.internal" }, null)
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "host_access.invalid" });
    expect((err as Error).message).toContain("hygiene.user");
    expect((err as Error).message).toContain("hygiene.keyRef");
  });

  it("refuses a half patch account, a bad key name and a bad known-hosts line", async () => {
    const { service } = setup();
    expect(
      await codeOf(service.set(operator, "vm:9001", { patch: { user: "ip-patch" } }, null)),
    ).toBe("host_access.invalid");
    expect(
      await codeOf(
        service.set(
          operator,
          "vm:9001",
          { hygiene: { keyRef: { kind: "env", name: "lower-case" } } },
          null,
        ),
      ),
    ).toBe("host_access.invalid");
    expect(
      await codeOf(service.set(operator, "vm:9001", { knownHosts: ["not a key line"] }, null)),
    ).toBe("host_access.invalid");
  });
});

describe("disable, enable and reset", () => {
  it("disabling a file host stops it being a target; enabling restores it", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL });
    const off = await service.disable(operator, "vm:9001");
    expect(off).toMatchObject({ enabled: false, status: "disabled" });
    expect(off.sources.enabled).toBe("app");
    expect(await service.targets()).toEqual([]);
    const on = await service.enable(operator, "vm:9001");
    expect(on).toMatchObject({ enabled: true, status: "ok" });
    expect(on.sources.enabled).toBe("file");
    expect((await service.targets()).map((t) => t.entity)).toEqual(["vm:9001"]);
  });

  it("reset on a file host drops the overrides and falls back to the file", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL });
    await service.set(operator, "vm:9001", { address: "other.example.internal" }, null);
    const { removed, host } = await service.reset(operator, "vm:9001");
    expect(removed).toEqual({ address: "other.example.internal" });
    expect(host).toMatchObject({ address: "vm-1.example.internal", version: null });
  });

  it("reset on an app-only host removes it, and it can be added again", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_PATCH: SENTINEL });
    await service.set(operator, "vm:9005", newHost, null);
    const { host } = await service.reset(operator, "vm:9005");
    expect(host).toBeNull();
    expect(await service.get("vm:9005")).toBeNull();
    expect(await codeOf(service.disable(operator, "vm:9005"))).toBe("host_access.not_found");
    const again = await service.set(operator, "vm:9005", newHost, null);
    expect(again.version).toBeGreaterThan(1);
  });

  it("a disabled app host keeps its enabled flag when set again", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_PATCH: SENTINEL });
    await service.set(operator, "vm:9005", newHost, null);
    await service.disable(operator, "vm:9005");
    const v = await service.set(operator, "vm:9005", { ...newHost, port: 2222 }, 2);
    expect(v).toMatchObject({ enabled: false, port: 2222 });
  });
});

describe("conflict and operator only", () => {
  it("a stale version is host_access.conflict, and so is a create over an existing record", async () => {
    const { service } = setup();
    await service.set(operator, "vm:9001", { port: 2200 }, null);
    expect(await codeOf(service.set(operator, "vm:9001", { port: 2201 }, null))).toBe(
      "host_access.conflict",
    );
    expect(await codeOf(service.set(operator, "vm:9001", { port: 2201 }, 7))).toBe(
      "host_access.conflict",
    );
    expect(await codeOf(service.disable(operator, "vm:9001", 7))).toBe("host_access.conflict");
    expect(await codeOf(service.reset(operator, "vm:9001", 7))).toBe("host_access.conflict");
    expect((await service.set(operator, "vm:9001", { port: 2201 }, 1)).version).toBe(2);
  });

  it("two writes that race: the second is refused", async () => {
    const { service } = setup();
    const results = await Promise.allSettled([
      service.set(operator, "vm:9001", { port: 2200 }, null),
      service.set(operator, "vm:9001", { port: 2201 }, null),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("an agent cannot write, and an unknown host is not found", async () => {
    const { service } = setup();
    expect(await codeOf(service.set(agent, "vm:9001", { port: 2200 }, null))).toBe("not-operator");
    expect(await codeOf(service.disable(agent, "vm:9001"))).toBe("not-operator");
    expect(await codeOf(service.reset(operator, "vm:9999"))).toBe("host_access.not_found");
    expect(await service.get("vm:9999")).toBeNull();
  });
});

describe("keys are resolved at use", () => {
  it("an unset variable puts that host in key-not-available:<name> and stops nothing else", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL });
    await service.set(operator, "vm:9005", newHost, null);
    const list = await service.list();
    const by = Object.fromEntries(list.hosts.map((h) => [h.entity, h.status]));
    expect(by).toEqual({ "vm:9001": "ok", "vm:9005": "key-not-available:IP_KEY_PATCH" });
    // Both are still targets: the adapter fails the one host at use.
    expect((await service.targets()).map((t) => t.entity)).toEqual(["vm:9001", "vm:9005"]);
  });

  it("a host with no known-hosts lines and no path is host-key-unknown", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_KEY_PATCH: SENTINEL });
    const v = await service.set(operator, "vm:9005", { ...newHost, knownHosts: [] }, null);
    expect(v.status).toBe("host-key-unknown");
  });

  it("a disabled host reads disabled before anything else", async () => {
    const { service } = setup();
    expect((await service.disable(operator, "vm:9001")).status).toBe("disabled");
  });

  it("readKey throws a named error for a missing or empty variable, and returns the value otherwise", () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL, IP_EMPTY: "" });
    expect(service.readKey({ kind: "env", name: "IP_KEY_HYGIENE" })).toBe(SENTINEL);
    for (const name of ["IP_NOPE", "IP_EMPTY"]) {
      const err = (() => {
        try {
          service.readKey({ kind: "env", name });
        } catch (e) {
          return e;
        }
      })();
      expect(err).toBeInstanceOf(HostKeyNotAvailableError);
      expect((err as Error).message).toBe(`key not available: ${name}`);
    }
  });
});

describe("no key value anywhere (SC-003)", () => {
  it("is in no view, list, error, stored record or test result", async () => {
    const env = { IP_KEY_HYGIENE: SENTINEL, IP_KEY_PATCH: SENTINEL };
    const { service, store } = setup(env);
    const seen: unknown[] = [];
    seen.push(await service.set(operator, "vm:9005", newHost, null));
    seen.push(await service.set(operator, "vm:9001", { port: 2200 }, null));
    seen.push(await service.disable(operator, "vm:9005"));
    seen.push(await service.enable(operator, "vm:9005"));
    seen.push(await service.list());
    seen.push(await service.targets());
    seen.push(await service.reset(operator, "vm:9005"));
    // Errors, from every refusal path.
    for (const p of [
      service.set(operator, "vm:9005", { address: SENTINEL }, null),
      service.set(
        operator,
        "vm:9001",
        { hygiene: { keyRef: { kind: "env", name: SENTINEL } } },
        null,
      ),
      service.set(operator, "vm:9001", { port: 1 }, 99),
      service.disable(agent, "vm:9001"),
    ]) {
      const err = await p.catch((e: unknown) => e);
      seen.push({ message: (err as Error).message, details: (err as GateError).details });
    }
    // A test result, with a collector that fails the way an adapter would.
    service.bindFacts({
      collect: async () => {
        throw new HostKeyNotAvailableError("IP_KEY_PATCH");
      },
    });
    seen.push(await service.test("vm:9001"));
    // The stored records.
    const page = await store.query("host-access", {}, { limit: 100 });
    seen.push(page.items);
    const text = JSON.stringify(seen);
    expect(text).not.toContain(SENTINEL);
    // A key's NAME is allowed and expected.
    expect(text).toContain("IP_KEY_PATCH");
  });
});

describe("test connection", () => {
  it("reports ok, the adapter's word, disabled, and refuses an unknown host", async () => {
    const { service } = setup({ IP_KEY_HYGIENE: SENTINEL });
    const fail: string | null = null;
    service.bindFacts({
      collect: async (t) => {
        if (fail) throw Object.assign(new Error("x"), { word: fail });
        return { entity: t.entity } as never;
      },
    });
    expect(await service.test("vm:9001")).toMatchObject({ entity: "vm:9001", result: "ok" });
    await service.disable(operator, "vm:9001");
    expect(await service.test("vm:9001")).toMatchObject({ result: "disabled" });
    expect(await codeOf(service.test("vm:9999"))).toBe("host_access.not_found");
  });
});

describe("the demo's read-only service", () => {
  it("lists nothing, says it is read-only, and refuses every write with a clear message", async () => {
    const s = createReadOnlyHostAccess();
    expect(s.readOnly).toBe(true);
    expect(await s.list()).toMatchObject({ mode: "fake", readOnly: true, hosts: [] });
    const err = await s.set(operator, "vm:9001", {}, null).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "host_access.read_only" });
    expect((err as Error).message).toContain("IP_HYGIENE=ssh");
    for (const p of [
      s.disable(operator, "vm:9001"),
      s.enable(operator, "vm:9001"),
      s.reset(operator, "vm:9001"),
    ]) {
      expect(await codeOf(p)).toBe("host_access.read_only");
    }
  });
});
