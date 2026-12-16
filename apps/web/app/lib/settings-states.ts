// Spec 163 D3: what each Settings section says about itself in its row. Every function takes data
// the section already loads and returns a sentence in words, whether something needs attention,
// and a mark only where a check passed or failed. Attention is set only where the data already
// says something is wrong.
import type {
  AuthzOverview,
  CredentialsView,
  ExpiryWindowsView,
  HostAccessList,
  HostAccessTestResult,
  McpUpstreamList,
  ModelList,
  NotificationSettingsView,
  PluginCheck,
  PluginsView,
  RealmView,
  WikiList,
} from "@infra-plane/contracts";

export type SettingsSectionMark = "ok" | "fail" | "checked";

export type SettingsSectionStatus = {
  /** A sentence in words, built from data the section already loads. */
  state: string;
  /** True only where the data already says something is wrong. */
  attention: boolean;
  mark?: SettingsSectionMark;
};

/** The status of a section that could not be read. */
export const COULD_NOT_BE_READ: SettingsSectionStatus = {
  state: "Could not be read.",
  attention: true,
  mark: "fail",
};

/** "1 host", "3 hosts". */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

const plain = (state: string): SettingsSectionStatus => ({ state, attention: false });
const withMark = (
  state: string,
  mark: SettingsSectionMark | null,
  attention = false,
): SettingsSectionStatus => ({ state, attention, ...(mark ? { mark } : {}) });

export function appearanceState(theme: string, assistantMode: string): SettingsSectionStatus {
  const t = theme === "system" ? "Theme follows the system." : `Theme is ${theme}.`;
  const a =
    assistantMode === "overlay"
      ? "The assistant floats over the page."
      : "The assistant is docked.";
  return plain(`${t} ${a}`);
}

export function realmState(view: RealmView): SettingsSectionStatus {
  const where =
    view.manifest === null ? "Set by variables and files." : "Read from the realm manifest.";
  return plain(
    `${where} ${countOf(view.sections.length, "section")}, ${countOf(view.variables.length, "variable")}.`,
  );
}

export function peopleState(overview: AuthzOverview): SettingsSectionStatus {
  const errors = overview.status.policyErrors.length;
  const base = `${countOf(overview.people.length, "person", "people")}, ${countOf(overview.bindings.length, "binding")}.`;
  if (errors > 0 || !overview.status.policiesValid) {
    return withMark(
      `${base} ${countOf(errors || 1, "policy has", "policies have")} an error.`,
      "fail",
      true,
    );
  }
  return plain(base);
}

export function hostAccessState(
  list: HostAccessList,
  results: Record<string, HostAccessTestResult | string>,
): SettingsSectionStatus {
  const failed = Object.values(results).filter(
    (r) => typeof r === "string" || (r.result !== "ok" && r.result !== "disabled"),
  ).length;
  const tested = Object.keys(results).length;
  const hosts = list.hosts.length === 0 ? "No hosts." : `${countOf(list.hosts.length, "host")}.`;
  const bad =
    failed === 0
      ? ""
      : failed === 1
        ? " 1 has an account that cannot sign in."
        : ` ${failed} have accounts that cannot sign in.`;
  return withMark(
    `${hosts}${bad}${list.readOnly ? " Read only." : ""}`,
    failed > 0 ? "fail" : tested > 0 ? "checked" : null,
    failed > 0,
  );
}

export function credentialsState(view: CredentialsView, nowMs: number): SettingsSectionStatus {
  const issued = view.recent.length;
  const stuck = view.recent.filter(
    (r) =>
      r.state === "revoke_failed" ||
      r.state === "expired" ||
      (r.state === "issued" && Date.parse(r.expiresAt) < nowMs),
  ).length;
  const base = `${countOf(view.adapters.length, "target")}, ${issued === 0 ? "none issued" : `${issued} issued`}.`;
  if (stuck > 0) {
    return withMark(
      `${base} ${stuck === 1 ? "1 is" : `${stuck} are`} past its expiry window or could not be revoked.`,
      "fail",
      true,
    );
  }
  return plain(base);
}

export function agentKeysState(
  keys: readonly { revokedAt: string | null }[],
): SettingsSectionStatus {
  const live = keys.filter((k) => k.revokedAt === null).length;
  const revoked = keys.length - live;
  if (keys.length === 0) return plain("No keys yet.");
  return plain(
    `${countOf(live, "key")} in use${revoked > 0 ? `, ${countOf(revoked, "key")} revoked` : ", none revoked"}.`,
  );
}

export function agentRuntimesState(
  runtimes: readonly { id: string; revokedAt: string | null }[],
  checks: Record<string, { pending: boolean; result?: { ok: boolean } | null }>,
): SettingsSectionStatus {
  const live = runtimes.filter((r) => r.revokedAt === null);
  if (live.length === 0) return plain("No runtime is set up.");
  const results = live.flatMap((r) => {
    const c = checks[r.id];
    return c && !c.pending && c.result ? [c.result.ok] : [];
  });
  const down = results.filter((ok) => !ok).length;
  const base = `${countOf(live.length, "runtime")}`;
  if (down > 0) {
    return withMark(
      `${base}, ${down === 1 ? "1 cannot be reached" : `${down} cannot be reached`}.`,
      "fail",
      true,
    );
  }
  if (results.length > 0 && results.length === live.length) {
    return withMark(`${base}, reachable.`, "checked");
  }
  return plain(`${base}.`);
}

type DiscoveryLike = {
  configured: boolean;
  instances: readonly unknown[];
  sourceOfTruth: null | {
    name: string;
    kind: string;
    devices: number;
    lastImportAt: string | null;
    error: string | null;
  };
};

export function sourceOfTruthState(status: DiscoveryLike | null): SettingsSectionStatus {
  if (status === null || !status.configured) return plain("Not set up.");
  const sot = status.sourceOfTruth;
  if (!sot) {
    return plain(
      `${countOf(status.instances.length, "discovery instance")}. No source of truth is set.`,
    );
  }
  if (sot.error) {
    return withMark(`${sot.name} (${sot.kind}): the last import failed.`, "fail", true);
  }
  return plain(
    `${sot.name} (${sot.kind}), ${countOf(sot.devices, "device")}${sot.lastImportAt ? "" : ", not imported yet"}.`,
  );
}

export function skippedDisksState(entries: readonly unknown[]): SettingsSectionStatus {
  return plain(
    entries.length === 0
      ? "No disk is left out of backups."
      : `${countOf(entries.length, "disk")} ${entries.length === 1 ? "is" : "are"} left out of backups.`,
  );
}

export function wikisState(list: WikiList): SettingsSectionStatus {
  const n = list.wikis.length;
  if (n === 0) return plain("No wiki is set up.");
  const bad = list.wikis.filter((w) => w.status === "problems" || w.status === "unreadable").length;
  if (bad > 0) {
    return withMark(
      `${countOf(n, "wiki")}, ${bad === 1 ? "1 has a problem" : `${bad} have problems`}.`,
      "fail",
      true,
    );
  }
  return withMark(`${countOf(n, "wiki")}, no problems.`, "ok");
}

export function enginesState(
  engines: readonly unknown[] | null,
  adapters = 0,
): SettingsSectionStatus {
  if (engines === null || engines.length === 0) return plain("No engine is configured.");
  return plain(`${countOf(engines.length, "engine")} on ${countOf(adapters, "adapter")}.`);
}

export function pluginsState(
  view: PluginsView,
  results: Record<string, PluginCheck> = {},
): SettingsSectionStatus {
  const n = view.plugins.length;
  if (n === 0) return plain("No plugin is configured.");
  const shown = view.plugins.map((p) => results[p.name] ?? p.lastCheck);
  const bad = shown.filter((c) => c !== null && !c.ok).length;
  const checked = shown.filter((c) => c !== null).length;
  if (bad > 0) {
    return withMark(
      `${countOf(n, "plugin")}, ${bad === 1 ? "1 cannot be reached" : `${bad} cannot be reached`}.`,
      "fail",
      true,
    );
  }
  if (checked === n) return withMark(`${countOf(n, "plugin")}, all reached.`, "ok");
  return plain(`${countOf(n, "plugin")}.`);
}

export function mcpServersState(list: McpUpstreamList): SettingsSectionStatus {
  const n = list.upstreams.length;
  if (n === 0) return plain("No server is set up.");
  const bad = list.upstreams.filter(
    (u) =>
      u.enabled &&
      (u.status.startsWith("header-missing") ||
        (u.lastCheck !== null && u.lastCheck.result !== "ok" && u.lastCheck.result !== "disabled")),
  ).length;
  const offered = list.upstreams.reduce((sum, u) => sum + u.offered.length, 0);
  const base = `${countOf(n, "server")}, ${countOf(offered, "tool")} offered to the assistant`;
  if (bad > 0) {
    return withMark(
      `${base}. ${bad === 1 ? "1 cannot be reached" : `${bad} cannot be reached`}.`,
      "fail",
      true,
    );
  }
  return plain(`${base}.`);
}

export function logsState(
  store: { name: string | null; error?: string | null } | null,
): SettingsSectionStatus {
  if (store === null) return plain("No log store is set up.");
  if (store.error)
    return withMark(`${store.name ?? "The log store"} reported an error.`, "fail", true);
  return plain(`${store.name ?? "A log store"}, read only.`);
}

export function storageState(
  loaded: {
    instances: readonly { reachable: boolean }[];
    probes: readonly { reachable: boolean }[];
  } | null,
): SettingsSectionStatus {
  if (loaded === null || (loaded.instances.length === 0 && loaded.probes.length === 0)) {
    return plain("Nothing found yet.");
  }
  const down =
    loaded.instances.filter((i) => !i.reachable).length +
    loaded.probes.filter((p) => !p.reachable).length;
  const base = `${countOf(loaded.instances.length, "instance")}, ${countOf(loaded.probes.length, "mount probe")}`;
  if (down > 0) {
    return withMark(
      `${base}. ${down === 1 ? "1 did not answer" : `${down} did not answer`}.`,
      "fail",
      true,
    );
  }
  return withMark(`${base}, all answering.`, "ok");
}

export function modelsState(list: ModelList): SettingsSectionStatus {
  const n = list.providers.length;
  if (n === 0) return plain("No provider is set up.");
  const failed = list.providers.filter((p) => p.lastTest !== null && !p.lastTest.ok).length;
  const answer = list.roles.find((r) => r.role === "answer");
  const uses = answer?.provider ? ` Answers use ${answer.provider}.` : "";
  if (failed > 0) {
    return withMark(
      `${countOf(n, "provider")}.${uses} ${failed === 1 ? "1 failed its last test" : `${failed} failed their last test`}.`,
      "fail",
      true,
    );
  }
  const allTested = list.providers.every((p) => p.lastTest !== null);
  return withMark(`${countOf(n, "provider")}.${uses}`, allTested ? "ok" : null);
}

export function answerQualityState(
  runs: readonly {
    state: string;
    startedAt: string;
    set: string;
    totals: { cases: number; passed: number } | null;
  }[],
  sets: readonly unknown[],
): SettingsSectionStatus {
  const last = [...runs]
    .filter((r) => r.state === "finished" && r.totals !== null)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (last?.totals) {
    return plain(
      `Last run of ${last.set}: ${last.totals.passed} of ${last.totals.cases} cases passed.`,
    );
  }
  return plain(sets.length === 0 ? "No golden set is offered." : "No run yet.");
}

export function notificationsState(settings: NotificationSettingsView): SettingsSectionStatus {
  const n = settings.notifiers.length;
  if (n === 0) return plain("Not set up.");
  const base = `${countOf(n, "notifier")}, ${countOf(settings.routes.length, "route")}.`;
  const failed = settings.notifiers.filter((x) => x.lastDelivery?.outcome === "failed").length;
  if (failed > 0) {
    return withMark(
      `${base} ${failed === 1 ? "The last delivery failed" : `${failed} notifiers failed their last delivery`}.`,
      "fail",
      true,
    );
  }
  const sent = settings.notifiers.some((x) => x.lastDelivery?.outcome === "sent");
  return withMark(base, sent ? "ok" : null);
}

export function expiryWindowsState(view: ExpiryWindowsView): SettingsSectionStatus {
  if (!view.configured) return plain("Not set up.");
  const { certificate, "vpn-key": key } = view.effective;
  return plain(
    `Warn ${certificate.noticeDays} days ahead for certificates, ${key.noticeDays} for keys.`,
  );
}

export function auditExportState(view: {
  status: "off" | "idle" | "ok" | "error";
  enabled: boolean;
  problems: readonly string[];
}): SettingsSectionStatus {
  if (view.status === "error") return withMark("Pushing stopped with an error.", "fail", true);
  if (!view.enabled || view.status === "off") return plain("Not set up.");
  if (view.problems.length > 0) {
    return withMark("Turned on, but the settings are incomplete.", "fail", true);
  }
  return view.status === "ok"
    ? withMark("Pushing.", "ok")
    : plain("Turned on, nothing pushed yet.");
}
