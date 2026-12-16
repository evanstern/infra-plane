// Host access form helpers (spec 064 D7): the edit form's state, its checks (the contract's own
// schemas, so the browser and the API agree) and the conversion to the fields a PUT sends. Keys are
// only ever NAMES here: nothing in this file has a place for a key value.
import {
  HOST_ENTITY_PATTERN,
  type HostAccessFields,
  type HostAccessSource,
  type HostAccessView,
  hostAccessFieldsSchema,
} from "@infra-plane/contracts";

export interface HostAccessFormState {
  entity: string;
  address: string;
  port: string;
  hygieneUser: string;
  hygieneKey: string;
  sudo: boolean;
  patchUser: string;
  patchKey: string;
  /** The drill account (spec 082): the user that owns the drill base folder, and its key's name. */
  drillUser: string;
  drillKey: string;
  /** The runbook account (spec 119): the user a runbook's host command runs as, and its key's name. */
  runbookUser: string;
  runbookKey: string;
  /** One known_hosts line per row. */
  knownHosts: string;
}

export const EMPTY_HOST_FORM: HostAccessFormState = {
  entity: "",
  address: "",
  port: "22",
  hygieneUser: "",
  hygieneKey: "",
  sudo: false,
  patchUser: "",
  patchKey: "",
  drillUser: "",
  drillKey: "",
  runbookUser: "",
  runbookKey: "",
  knownHosts: "",
};

/** The form for an existing host (its effective values), or an empty one for a new host. */
export function formFromHost(host: HostAccessView | null): HostAccessFormState {
  if (host === null) return { ...EMPTY_HOST_FORM };
  return {
    entity: host.entity,
    address: host.address ?? "",
    port: String(host.port),
    hygieneUser: host.hygiene.user ?? "",
    hygieneKey: host.hygiene.keyRef?.name ?? "",
    sudo: host.hygiene.sudo,
    patchUser: host.patch?.user ?? "",
    patchKey: host.patch?.keyRef?.name ?? "",
    drillUser: host.drill?.user ?? "",
    drillKey: host.drill?.keyRef?.name ?? "",
    runbookUser: host.runbook?.user ?? "",
    runbookKey: host.runbook?.keyRef?.name ?? "",
    knownHosts: host.knownHosts.join("\n"),
  };
}

const lines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

export type HostFormResult =
  | { ok: true; fields: HostAccessFields }
  | { ok: false; errors: Record<string, string> };

/** Which form field an issue path in the fields schema belongs to. */
function fieldOf(path: readonly PropertyKey[]): string {
  const [a, b] = path.map(String);
  if (a === "hygiene") return b === "keyRef" ? "hygieneKey" : b === "sudo" ? "sudo" : "hygieneUser";
  if (a === "patch") return b === "keyRef" ? "patchKey" : "patchUser";
  if (a === "drill") return b === "keyRef" ? "drillKey" : "drillUser";
  if (a === "runbook") return b === "keyRef" ? "runbookKey" : "runbookUser";
  return a ?? "form";
}

/**
 * Builds the fields a save sends, or the errors to show. The PUT replaces the app's record, so the
 * result starts from the record's current overrides and sets only what the editor changed from the
 * effective values: a field the file supplies stays the file's until the editor changes it. A new
 * host (`host` null) sends everything it has.
 */
export function fieldsFromForm(
  form: HostAccessFormState,
  host: HostAccessView | null,
): HostFormResult {
  const errors: Record<string, string> = {};
  const entity = form.entity.trim();
  if (host === null && !HOST_ENTITY_PATTERN.test(entity)) {
    errors.entity = "Use vm:<vmid> or node:<name>, for example vm:9005.";
  }
  const address = form.address.trim();
  if (address === "") errors.address = "An address is required.";
  const portText = form.port.trim();
  const port = portText === "" ? 22 : Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.port = "The port is a number from 1 to 65535.";
  }
  const hygieneUser = form.hygieneUser.trim();
  const hygieneKey = form.hygieneKey.trim();
  if (hygieneUser === "") errors.hygieneUser = "A hygiene user is required.";
  if (hygieneKey === "") errors.hygieneKey = "A key variable name is required.";
  const patchUser = form.patchUser.trim();
  const patchKey = form.patchKey.trim();
  if ((patchUser === "") !== (patchKey === "")) {
    errors[patchUser === "" ? "patchUser" : "patchKey"] =
      "Patching needs both a user and a key variable name, or neither.";
  }
  const drillUser = form.drillUser.trim();
  const drillKey = form.drillKey.trim();
  if ((drillUser === "") !== (drillKey === "")) {
    errors[drillUser === "" ? "drillUser" : "drillKey"] =
      "Archive drills need both a user and a key variable name, or neither.";
  }
  const runbookUser = form.runbookUser.trim();
  const runbookKey = form.runbookKey.trim();
  if ((runbookUser === "") !== (runbookKey === "")) {
    errors[runbookUser === "" ? "runbookUser" : "runbookKey"] =
      "Host commands need both a user and a key variable name, or neither.";
  }
  const known = lines(form.knownHosts);
  if (known.length === 0 && (host === null || host.knownHostsPath === null)) {
    errors.knownHosts = "Add at least one known-hosts line.";
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  // Start from the record's overrides, then apply what differs from the effective values.
  const base: HostAccessFields = host?.overrides ?? {};
  const next: HostAccessFields = { ...base };
  if (host === null || address !== (host.address ?? "") || base.address !== undefined) {
    next.address = address;
  }
  if (host === null || port !== host.port || base.port !== undefined) next.port = port;

  const hygiene = { ...(base.hygiene ?? {}) };
  if (host === null || hygieneUser !== (host.hygiene.user ?? "") || hygiene.user !== undefined) {
    hygiene.user = hygieneUser;
  }
  if (
    host === null ||
    hygieneKey !== (host.hygiene.keyRef?.name ?? "") ||
    hygiene.keyRef !== undefined
  ) {
    hygiene.keyRef = { kind: "env", name: hygieneKey };
  }
  if (host === null || form.sudo !== host.hygiene.sudo || hygiene.sudo !== undefined) {
    hygiene.sudo = form.sudo;
  }
  if (Object.keys(hygiene).length > 0) next.hygiene = hygiene;
  else delete next.hygiene;

  if (patchUser === "" && patchKey === "") {
    delete next.patch;
  } else {
    const patch = { ...(base.patch ?? {}) };
    if (host === null || patchUser !== (host.patch?.user ?? "") || patch.user !== undefined) {
      patch.user = patchUser;
    }
    if (
      host === null ||
      patchKey !== (host.patch?.keyRef?.name ?? "") ||
      patch.keyRef !== undefined
    ) {
      patch.keyRef = { kind: "env", name: patchKey };
    }
    next.patch = patch;
  }

  if (drillUser === "" && drillKey === "") {
    delete next.drill;
  } else {
    const drill = { ...(base.drill ?? {}) };
    if (host === null || drillUser !== (host.drill?.user ?? "") || drill.user !== undefined) {
      drill.user = drillUser;
    }
    if (
      host === null ||
      drillKey !== (host.drill?.keyRef?.name ?? "") ||
      drill.keyRef !== undefined
    ) {
      drill.keyRef = { kind: "env", name: drillKey };
    }
    next.drill = drill;
  }

  if (runbookUser === "" && runbookKey === "") {
    delete next.runbook;
  } else {
    const runbook = { ...(base.runbook ?? {}) };
    if (host === null || runbookUser !== (host.runbook?.user ?? "") || runbook.user !== undefined) {
      runbook.user = runbookUser;
    }
    if (
      host === null ||
      runbookKey !== (host.runbook?.keyRef?.name ?? "") ||
      runbook.keyRef !== undefined
    ) {
      runbook.keyRef = { kind: "env", name: runbookKey };
    }
    next.runbook = runbook;
  }

  if (known.length > 0) next.knownHosts = known;
  else delete next.knownHosts;

  const parsed = hostAccessFieldsSchema.safeParse(next);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = fieldOf(issue.path);
      if (errors[field] === undefined) errors[field] = issue.message;
    }
    return { ok: false, errors };
  }
  return { ok: true, fields: parsed.data };
}

/** The status word a view carries, split into its kind and (for a missing key) the variable name. */
export type HostStatusKind = "ok" | "disabled" | "host-key-unknown" | "key-not-available";

export function parseHostStatus(status: string): { kind: HostStatusKind; name: string | null } {
  if (status.startsWith("key-not-available:")) {
    return { kind: "key-not-available", name: status.slice("key-not-available:".length) };
  }
  if (status === "disabled" || status === "host-key-unknown") return { kind: status, name: null };
  return { kind: "ok", name: null };
}

export const sourceLabel = (s: HostAccessSource | null): string => s ?? "";

/** What a reset drops, in words, from the fields the app record sets. */
export function overrideNames(overrides: HostAccessFields): string[] {
  const names: string[] = [];
  if (overrides.address !== undefined) names.push("the address");
  if (overrides.port !== undefined) names.push("the port");
  if (overrides.hygiene?.user !== undefined) names.push("the hygiene user");
  if (overrides.hygiene?.keyRef !== undefined) names.push("the hygiene key name");
  if (overrides.hygiene?.sudo !== undefined) names.push("the sudo setting");
  if (overrides.patch !== undefined) names.push("the patch account");
  if (overrides.drill !== undefined) names.push("the drill account");
  if (overrides.runbook !== undefined) names.push("the runbook account");
  if (overrides.knownHosts !== undefined) names.push("the known-hosts lines");
  if (overrides.enabled === false) names.push("the disabled setting");
  return names;
}

/** A host row's sentence and mark (spec 164 D2), from its status and this visit's last test. */
export function hostRowSentence(
  host: { status: string },
  result: { result: string; detail: string | null } | string | undefined,
): { text: string; mark: "pass" | "fail" | null } {
  const { kind, name } = parseHostStatus(host.status);
  if (kind === "key-not-available") return { text: `Key not available: ${name}.`, mark: "fail" };
  if (kind === "host-key-unknown") return { text: "Host key not yet trusted.", mark: "fail" };
  if (kind === "disabled") return { text: "Disabled.", mark: null };
  if (result === undefined) return { text: "Not tested yet.", mark: null };
  if (typeof result === "string") return { text: `Fails: ${result}.`, mark: "fail" };
  if (result.result === "ok") return { text: "Signs in.", mark: "pass" };
  return { text: `Fails: ${result.detail ?? result.result}.`, mark: "fail" };
}

/** "Tested 3 hosts: 2 pass, 1 fails." */
export function testAllTally(passed: number, failed: number): string {
  const n = passed + failed;
  const hosts = n === 1 ? "1 host" : `${n} hosts`;
  return `Tested ${hosts}: ${passed} pass, ${failed} ${failed === 1 ? "fails" : "fail"}.`;
}
