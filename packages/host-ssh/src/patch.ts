// The SSH host-actions adapter (ADR-0042): the patch adapter. It logs in as the patch account and
// runs exactly one command, `sudo -n /usr/local/libexec/infra-plane-patch <all|security>`; there is
// no code path that builds any other command line, and the scope is checked against the two words
// before it is placed in it. It reuses the SSH transport and the strict known-hosts check of the
// collector adapter, never logs or returns a credential, and maps every failure to one of the five
// words. The patch script's text and its output format live in patch-script.ts.
import { readFileSync } from "node:fs";
import {
  HOST_PATCH_SCOPES,
  HostActionsError,
  type HostActionsPort,
  type HostErrorWord,
  type HostPatchResult,
  type HostPatchScope,
  type HostTarget,
  isHostFactsError,
  MAX_HOST_UPDATES,
  MAX_PATCH_LINE_LENGTH,
  MAX_PATCH_OUTPUT_LINES,
  type PatchRequest,
  redactSecrets,
} from "@infra-plane/core";
import { checkHostKey, type parseKnownHosts } from "./known-hosts.js";
import { PATCH_PATH, PATCH_VERSION } from "./patch-script.js";
import { type SshExec, ssh2Exec } from "./ssh.js";
import {
  createTargetSource,
  type KeySource,
  KeyUnavailable,
  loadKnownHosts,
  resolvePrivateKey,
  type TargetProvider,
} from "./targets.js";

/** One host to patch. `privateKey` is the key text, resolved from the patch account's identityEnv. */
export interface SshPatchTargetConfig {
  readonly entity: string;
  readonly address: string;
  readonly port: number;
  /** The patch account, not the read-only hygiene account. */
  readonly user: string;
  readonly privateKey: KeySource;
  readonly knownHostsPath?: string | undefined;
  readonly knownHosts?: readonly string[] | undefined;
}

const HEADER = /^@@([a-z][a-z-]*)(?: (.*))?$/;

const unsupported = (message: string): HostActionsError =>
  new HostActionsError("unsupported", message);

const isScope = (v: unknown): v is HostPatchScope =>
  typeof v === "string" && (HOST_PATCH_SCOPES as readonly string[]).includes(v);

/**
 * Parses the patch script's output. Every line of the package manager's own output is prefixed by
 * the script, so none can forge a header; a run that was cut off (no `@@end`) or that has no exit
 * status is not a result and is refused as `unsupported`.
 */
export const parsePatchOutput = (text: string): HostPatchResult => {
  const headers = new Map<string, string>();
  const changed: HostPatchResult["changed"] = [];
  let changedCount = 0;
  const log: string[] = [];
  let section: "changed" | "log" | null = null;
  let sawEnd = false;
  let first = true;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (first) {
      if (line.trim() === "") continue;
      first = false;
      if (line !== `@@patch ${PATCH_VERSION}`) {
        throw unsupported("the patch script's output is not in the format this adapter reads");
      }
    }
    const m = HEADER.exec(line);
    if (m) {
      const name = m[1] as string;
      const arg = (m[2] ?? "").trim();
      if (name === "changed" || name === "log") section = name;
      else {
        section = null;
        if (!headers.has(name)) headers.set(name, arg);
      }
      if (name === "end") sawEnd = true;
      continue;
    }
    if (section === "changed" && line.startsWith("P ")) {
      const parts = line.slice(2).split(" ");
      const [name, from, to] = parts;
      if (parts.length !== 3 || !name || !from || !to || to === "-") continue;
      changedCount++;
      if (changed.length < MAX_HOST_UPDATES) {
        changed.push({ name, from: from === "-" ? null : from, to });
      }
    } else if (section === "log" && line.startsWith("L ")) {
      log.push(line.slice(2));
    }
  }
  if (first) throw unsupported("the patch script printed nothing");
  if (!sawEnd) throw unsupported("the patch script's output was cut off before its end");
  const pm = headers.get("pm");
  if (pm !== "apt" && pm !== "dnf") {
    throw unsupported("the host has neither apt nor dnf, so the patch script did nothing");
  }
  const scope = headers.get("scope");
  if (!isScope(scope)) throw unsupported("the patch script refused its scope");
  const rcText = headers.get("rc");
  if (rcText === undefined || !/^\d{1,3}$/.test(rcText)) {
    throw unsupported("the patch script did not report an exit status");
  }
  const exitStatus = Number(rcText);
  return {
    outcome: exitStatus === 0 ? "succeeded" : "failed",
    scope,
    packageManager: pm,
    exitStatus,
    changed,
    changedCount,
    rebootRequired: headers.get("reboot") === "yes",
    output: log
      .slice(-MAX_PATCH_OUTPUT_LINES)
      .map((l) => redactSecrets(l).slice(0, MAX_PATCH_LINE_LENGTH)),
  };
};

export interface SshHostActionsOptions {
  /** Only these hosts can be patched: the targets whose entry has a patch account. */
  readonly targets: TargetProvider<SshPatchTargetConfig>;
  readonly clock?: () => Date;
  /** The SSH transport. Default: the ssh2 client. Tests inject recorded output. */
  readonly exec?: SshExec;
  /** Reads the known-hosts file. Default: UTF-8 from disk. */
  readonly readFile?: (path: string) => string;
}

const SUDO_REFUSED =
  /password is required|not allowed|may not run|not in the sudoers|no tty present/i;

const MESSAGES: Record<HostErrorWord, string> = {
  unreachable: "the host could not be reached over SSH",
  unauthorized: "the host refused the patch account or key",
  "host-key-mismatch": "the host key does not match the known-hosts file",
  timeout: "the patch did not finish before its deadline",
  unsupported: "the host did not answer in a form this adapter can read",
};

export const createSshHostActions = (opts: SshHostActionsOptions): HostActionsPort => {
  const clock = opts.clock ?? (() => new Date());
  const exec = opts.exec ?? ssh2Exec;
  const readFile = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const source = createTargetSource(opts.targets);
  return {
    kind: "ssh",
    capabilities: () => ({ actions: ["patch"], scopes: [...HOST_PATCH_SCOPES] }),
    targets: () => source.current().map((t) => ({ entity: t.entity })),
    // A fixed list has nothing to re-read; only a provider gets `refresh`.
    ...(typeof opts.targets === "function"
      ? {
          refresh: async (): Promise<void> => {
            await source.load();
          },
        }
      : {}),
    async patch(
      target: HostTarget,
      request: PatchRequest,
      deadline: Date,
    ): Promise<HostPatchResult> {
      // The scope is one of two words before it goes anywhere near a command line.
      const scope: unknown = request?.scope;
      if (!isScope(scope)) throw unsupported("the scope must be all or security");
      const cfg = (await source.load()).find((t) => t.entity === target.entity);
      if (!cfg) throw unsupported("the target is not configured for patching");
      if (deadline.getTime() <= clock().getTime()) {
        throw new HostActionsError("timeout", MESSAGES.timeout);
      }
      let known: ReturnType<typeof parseKnownHosts>;
      try {
        known = loadKnownHosts(cfg, readFile);
      } catch {
        throw new HostActionsError("host-key-mismatch", "the known-hosts entries cannot be read");
      }
      let privateKey: string;
      try {
        privateKey = await resolvePrivateKey(cfg.privateKey);
      } catch (err) {
        throw new HostActionsError(
          "unauthorized",
          err instanceof KeyUnavailable ? err.message : "the credential cannot be read",
        );
      }
      let res: Awaited<ReturnType<SshExec>>;
      try {
        res = await exec({
          address: cfg.address,
          port: cfg.port,
          user: cfg.user,
          privateKey,
          command: `sudo -n ${PATCH_PATH} ${scope}`,
          stdin: null,
          deadline,
          checkHostKey: (key) => checkHostKey(known, cfg.address, cfg.port, key),
        });
      } catch (err) {
        const word: HostErrorWord = isHostFactsError(err) ? err.word : "unreachable";
        throw new HostActionsError(word, MESSAGES[word]);
      }
      try {
        return parsePatchOutput(res.stdout);
      } catch (err) {
        if (err instanceof HostActionsError && err.word === "unsupported") {
          if (SUDO_REFUSED.test(res.stderr)) {
            throw new HostActionsError(
              "unauthorized",
              "the sudo rule for the patch script is missing or does not allow it",
            );
          }
          throw unsupported(
            `the patch script is not installed at ${PATCH_PATH} on the host, or it answered in a form this adapter cannot read`,
          );
        }
        throw err;
      }
    },
  };
};
