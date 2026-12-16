// Spec 163 T003 (D3): each section says where it stands in words, and flags attention only where
// the data says something is wrong.
import type { CredentialsView, HostAccessList, WikiList } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  agentKeysState,
  agentRuntimesState,
  appearanceState,
  auditExportState,
  credentialsState,
  enginesState,
  hostAccessState,
  pluginsState,
  skippedDisksState,
  sourceOfTruthState,
  storageState,
  wikisState,
} from "../app/lib/settings-states";

const hostList = (n: number): HostAccessList =>
  ({
    mode: "ssh",
    readOnly: false,
    note: null,
    hosts: Array.from({ length: n }, (_, i) => ({ entity: `host:h${i}` })),
  }) as unknown as HostAccessList;

describe("settings states", () => {
  it("host access counts hosts and flags a failed test", () => {
    expect(hostAccessState(hostList(3), {})).toEqual({ state: "3 hosts.", attention: false });
    const failed = hostAccessState(hostList(3), {
      "host:h0": { entity: "host:h0", result: "permission-denied", detail: null, at: "t" },
    } as never);
    expect(failed.state).toBe("3 hosts. 1 has an account that cannot sign in.");
    expect(failed.attention).toBe(true);
    expect(failed.mark).toBe("fail");
    const ok = hostAccessState(hostList(1), {
      "host:h0": { entity: "host:h0", result: "ok", detail: null, at: "t" },
    });
    expect(ok).toEqual({ state: "1 host.", attention: false, mark: "checked" });
  });

  it("wikis are ok without problems and need attention with one", () => {
    const list = (status: string): WikiList =>
      ({ wikis: [{ status: "ok" }, { status }] }) as unknown as WikiList;
    expect(wikisState(list("ok"))).toEqual({
      state: "2 wikis, no problems.",
      attention: false,
      mark: "ok",
    });
    const bad = wikisState(list("problems"));
    expect(bad.attention).toBe(true);
    expect(bad.state).toBe("2 wikis, 1 has a problem.");
    expect(wikisState({ wikis: [] }).state).toBe("No wiki is set up.");
  });

  it("credentials flag one past its expiry window", () => {
    const view = (state: string, expiresAt: string): CredentialsView =>
      ({
        adapters: [{}, {}],
        recent: [{ state, expiresAt }],
        readAt: "t",
      }) as unknown as CredentialsView;
    const now = Date.parse("2026-12-16T00:00:00Z");
    expect(credentialsState(view("issued", "2026-12-17T00:00:00Z"), now)).toEqual({
      state: "2 targets, 1 issued.",
      attention: false,
    });
    expect(credentialsState(view("issued", "2026-12-15T00:00:00Z"), now).attention).toBe(true);
    expect(credentialsState(view("revoke_failed", "2026-12-17T00:00:00Z"), now).attention).toBe(
      true,
    );
  });

  it("agent keys, runtimes, disks and engines read in words", () => {
    expect(agentKeysState([{ revokedAt: null }, { revokedAt: "t" }]).state).toBe(
      "1 key in use, 1 key revoked.",
    );
    expect(agentKeysState([]).state).toBe("No keys yet.");
    expect(agentRuntimesState([{ id: "a", revokedAt: null }], {}).state).toBe("1 runtime.");
    const down = agentRuntimesState([{ id: "a", revokedAt: null }], {
      a: { pending: false, result: { ok: false } },
    });
    expect(down.attention).toBe(true);
    expect(skippedDisksState([{}]).state).toBe("1 disk is left out of backups.");
    expect(skippedDisksState([]).state).toBe("No disk is left out of backups.");
    expect(enginesState([{}, {}, {}, {}], 2).state).toBe("4 engines on 2 adapters.");
    expect(enginesState([]).state).toBe("No engine is configured.");
  });

  it("plugins, storage, audit export and source of truth", () => {
    const plugin = (ok: boolean | null) => ({
      name: "p",
      host: "h",
      usedBy: [],
      lastCheck: ok === null ? null : { ok, at: "t", ports: [], error: null },
    });
    expect(pluginsState({ plugins: [plugin(true), plugin(true)] } as never)).toEqual({
      state: "2 plugins, all reached.",
      attention: false,
      mark: "ok",
    });
    expect(pluginsState({ plugins: [plugin(false)] } as never).attention).toBe(true);
    expect(pluginsState({ plugins: [plugin(null)] } as never).mark).toBeUndefined();
    expect(storageState(null).state).toBe("Nothing found yet.");
    expect(storageState({ instances: [{ reachable: false }], probes: [] }).attention).toBe(true);
    expect(auditExportState({ status: "off", enabled: false, problems: [] }).state).toBe(
      "Not set up.",
    );
    expect(auditExportState({ status: "error", enabled: true, problems: [] }).attention).toBe(true);
    expect(sourceOfTruthState(null).state).toBe("Not set up.");
  });

  it("appearance says the theme and the assistant mode", () => {
    expect(appearanceState("system", "docked").state).toBe(
      "Theme follows the system. The assistant is docked.",
    );
    expect(appearanceState("dark", "overlay").state).toBe(
      "Theme is dark. The assistant floats over the page.",
    );
  });
});
