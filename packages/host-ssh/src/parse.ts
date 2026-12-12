// Parses the collector's sectioned output into HostFacts (ADR-0028). The only place a key body
// is read: the fingerprint is computed here from the key and the body is discarded. Nothing in
// the result, and nothing in a thrown error, can carry a key body or a password hash.
import { createHash } from "node:crypto";
import { type HostFacts, HostFactsError, MAX_HOST_UPDATES } from "@infra-plane/core";
import { COLLECTOR_VERSION } from "./collector.js";

type Facts = HostFacts;
type Unreadable = Facts["unreadable"][number];
type Update = NonNullable<Facts["updates"]>["items"][number];

interface Section {
  readonly name: string;
  readonly arg: string;
  readonly lines: string[];
}

const HEADER = /^@@([a-z][a-z-]*)(?: (.*))?$/;

const splitSections = (text: string): Section[] => {
  const sections: Section[] = [];
  let current: Section | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    const m = HEADER.exec(line);
    if (m) {
      current = { name: m[1] as string, arg: (m[2] ?? "").trim(), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
};

const unquote = (v: string): string => v.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");

const NON_LOGIN_SHELL = /(?:nologin|false|sync|shutdown|halt)$/;

const KEY_TYPE =
  /^(?:ssh-ed25519|ssh-rsa|ssh-dss|ecdsa-sha2-nistp(?:256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

interface Token {
  readonly text: string;
  readonly end: number;
}

/** Splits on whitespace outside double quotes (key options may hold quoted spaces). */
const tokenize = (line: string): Token[] => {
  const tokens: Token[] = [];
  let start = -1;
  let quoted = false;
  for (let i = 0; i <= line.length; i++) {
    const ch = line[i];
    const boundary = ch === undefined || (!quoted && (ch === " " || ch === "\t"));
    if (boundary) {
      if (start >= 0) tokens.push({ text: line.slice(start, i), end: i });
      start = -1;
    } else {
      if (start < 0) start = i;
      if (ch === '"') quoted = !quoted;
    }
  }
  return tokens;
};

export interface ParsedKey {
  readonly fingerprint: string;
  readonly type: string;
  readonly comment: string;
}

/** The fingerprint, type and comment of one authorized_keys line; null for anything else. */
export const parseAuthorizedKeyLine = (line: string): ParsedKey | null => {
  const trimmed = line.trim();
  if (trimmed === "" || trimmed.startsWith("#")) return null;
  const tokens = tokenize(trimmed);
  for (let i = 0; i + 1 < tokens.length; i++) {
    const type = (tokens[i] as Token).text;
    const body = tokens[i + 1] as Token;
    if (!KEY_TYPE.test(type) || !BASE64.test(body.text)) continue;
    const blob = Buffer.from(body.text, "base64");
    if (blob.length < 8) continue;
    const len = blob.readUInt32BE(0);
    if (blob.subarray(4, 4 + len).toString("latin1") !== type) continue;
    const fingerprint = `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;
    const comment = trimmed.slice(body.end).trim().slice(0, 200);
    return { fingerprint, type, comment };
  }
  return null;
};

const rc = (sections: readonly Section[], name: string): number | null => {
  const s = sections.find((x) => x.name === name);
  if (!s) return null;
  const n = Number(s.arg);
  return Number.isInteger(n) ? n : null;
};

const rebootReason = (items: readonly string[], kernel: RegExp): string | null => {
  if (items.length === 0) return null;
  if (items.some((i) => kernel.test(i))) return "new kernel";
  const shown = items.slice(0, 5).join(", ");
  return items.length > 5 ? `${shown} and ${items.length - 5} more` : shown;
};

const APT_LINE = /^([^/\s]+)\/(\S+)\s+(\S+)\s+\S+(?:\s+\[upgradable from: .*\])?$/;
const DNF_LINE = /^(\S+)\.([A-Za-z0-9_]+)\s+(\S+)\s+\S+$/;

const parseDnfList = (
  lines: readonly string[],
): { key: string; name: string; version: string }[] => {
  const out: { key: string; name: string; version: string }[] = [];
  for (const line of lines) {
    if (/^Obsoleting Packages/.test(line)) break;
    const m = DNF_LINE.exec(line.trim());
    if (m) out.push({ key: `${m[1]}.${m[2]}`, name: m[1] as string, version: m[3] as string });
  }
  return out;
};

const finishUpdates = (all: Update[]): NonNullable<Facts["updates"]> => {
  const sorted = [...all].sort(
    (a, b) => Number(b.security) - Number(a.security) || a.name.localeCompare(b.name),
  );
  return {
    pending: all.length,
    security: all.filter((u) => u.security).length,
    items: sorted.slice(0, MAX_HOST_UPDATES),
    truncated: sorted.length > MAX_HOST_UPDATES,
  };
};

export interface ParseContext {
  readonly entity: string;
  readonly now: Date;
}

/**
 * Throws HostFactsError("unsupported") when the text is not collector output (no header, or a
 * different format version). A cut-short or partly readable output yields facts with the
 * missing parts null and named in `unreadable`.
 */
export const parseCollectorOutput = (text: string, ctx: ParseContext): HostFacts => {
  const sections = splitSections(text);
  const header = sections.find((s) => s.name === "collector");
  if (!header) {
    throw new HostFactsError("unsupported", "the host did not return collector output");
  }
  if (header.arg !== String(COLLECTOR_VERSION)) {
    throw new HostFactsError(
      "unsupported",
      `the collector on the host is format ${header.arg}; this adapter reads format ${COLLECTOR_VERSION}`,
    );
  }
  const get = (name: string) => sections.find((s) => s.name === name);
  const complete = get("end") !== undefined;
  const unreadable: Unreadable[] = [];
  const cut = "the output was cut short";
  const note = (part: Unreadable["part"], reason: string) => unreadable.push({ part, reason });

  // OS
  let os: Facts["os"] = null;
  const osSec = get("os");
  if (osSec) {
    const kv = new Map<string, string>();
    for (const l of osSec.lines) {
      const m = /^([A-Z_]+)=(.*)$/.exec(l);
      if (m) kv.set(m[1] as string, unquote((m[2] as string).trim()));
    }
    const family = kv.get("ID");
    if (family)
      os = { family, version: kv.get("VERSION_ID") ?? null, name: kv.get("PRETTY_NAME") ?? null };
  }
  if (!os) note("os", osSec ? "the OS release file is missing or has no ID" : cut);

  // Package manager, updates, reboot
  const pmArg = get("pm")?.arg;
  const packageManager: Facts["packageManager"] =
    pmArg === "apt" || pmArg === "dnf" ? pmArg : "unknown";
  let updates: Facts["updates"] = null;
  let reboot: Facts["reboot"] = null;
  if (packageManager === "apt") {
    const list = get("updates");
    const code = rc(sections, "updates-rc");
    if (list && code === 0) {
      const items: Update[] = [];
      for (const l of list.lines) {
        const m = APT_LINE.exec(l.trim());
        if (m) {
          items.push({
            name: m[1] as string,
            version: m[3] as string,
            security: (m[2] as string).split(",").some((s) => /security/i.test(s)),
          });
        }
      }
      updates = finishUpdates(items);
    } else {
      note("updates", list ? "the package list could not be read" : cut);
    }
    const r = get("reboot");
    if (r?.arg === "yes" || r?.arg === "no") {
      const pkgs = (get("reboot-pkgs")?.lines ?? []).map((l) => l.trim()).filter(Boolean);
      reboot = {
        required: r.arg === "yes",
        reason: r.arg === "yes" ? rebootReason(pkgs, /^linux-(?:image|base|generic|signed)/) : null,
      };
    } else {
      note("reboot", cut);
    }
  } else if (packageManager === "dnf") {
    const list = get("updates");
    const code = rc(sections, "updates-rc");
    if (list && (code === 0 || code === 100)) {
      const all = code === 100 ? parseDnfList(list.lines) : [];
      const secCode = rc(sections, "updates-security-rc");
      const sec = new Set(
        secCode === 100 ? parseDnfList(get("updates-security")?.lines ?? []).map((x) => x.key) : [],
      );
      if (secCode !== 0 && secCode !== 100) {
        note("updates", "security updates could not be told apart from the others");
      }
      updates = finishUpdates(
        all.map((x) => ({ name: x.name, version: x.version, security: sec.has(x.key) })),
      );
    } else {
      note("updates", list ? "the package metadata could not be read" : cut);
    }
    const code2 = rc(sections, "reboot-rc");
    if (code2 === 0 || code2 === 1) {
      const items = (get("reboot-info")?.lines ?? [])
        .map((l) => /^\s*\*\s+(\S.*)$/.exec(l)?.[1]?.trim())
        .filter((x): x is string => x !== undefined);
      reboot = {
        required: code2 === 1,
        reason: code2 === 1 ? rebootReason(items, /kernel/i) : null,
      };
    } else {
      note("reboot", get("reboot-info") ? "the reboot check could not be run" : cut);
    }
  } else if (get("pm")) {
    note("updates", "no supported package manager (apt or dnf)");
    note("reboot", "the reboot state needs a supported package manager (apt or dnf)");
  } else {
    note("updates", cut);
    note("reboot", cut);
  }

  // Accounts
  let accounts: Facts["accounts"] = null;
  const passwd = get("passwd");
  const shadow = get("shadow");
  const passwordFlags = new Map<string, boolean>();
  if (shadow?.arg === "ok") {
    for (const l of shadow.lines) {
      const m = /^([^:\s]+):(set|none)$/.exec(l.trim());
      if (m) passwordFlags.set(m[1] as string, m[2] === "set");
    }
  } else {
    note("passwords", shadow ? "the shadow file needs the sudo rule" : cut);
  }
  if (passwd) {
    accounts = [];
    for (const l of passwd.lines) {
      const f = l.split(":");
      if (f.length < 7) continue;
      const uid = Number(f[2]);
      if (!Number.isInteger(uid) || uid < 0) continue;
      const shell = f[6] as string;
      if (uid !== 0 && NON_LOGIN_SHELL.test(shell)) continue;
      const name = f[0] as string;
      accounts.push({
        name,
        uid,
        shell: shell === "" ? "/bin/sh" : shell,
        passwordSet: shadow?.arg === "ok" ? (passwordFlags.get(name) ?? null) : null,
      });
    }
  } else {
    note("accounts", cut);
  }

  // Keys
  const byFingerprint = new Map<string, { type: string; comment: string; accounts: Set<string> }>();
  const unreadableAccounts: string[] = [];
  let readAny = false;
  for (const s of sections) {
    if (s.name === "keys-unreadable") unreadableAccounts.push(s.arg);
    if (s.name !== "keys") continue;
    readAny = true;
    for (const l of s.lines) {
      if (!l.startsWith("K ")) continue;
      const k = parseAuthorizedKeyLine(l.slice(2));
      if (!k) continue;
      const entry = byFingerprint.get(k.fingerprint) ?? {
        type: k.type,
        comment: k.comment,
        accounts: new Set<string>(),
      };
      entry.accounts.add(s.arg);
      byFingerprint.set(k.fingerprint, entry);
    }
  }
  let keys: Facts["keys"] = null;
  if (!complete && !readAny) {
    note("keys", cut);
  } else if (readAny || unreadableAccounts.length === 0) {
    keys = [...byFingerprint.entries()]
      .map(([fingerprint, e]) => ({
        fingerprint,
        type: e.type,
        comment: e.comment,
        accounts: [...e.accounts].sort(),
      }))
      .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  }
  if (unreadableAccounts.length > 0) {
    const names = unreadableAccounts.slice(0, 10).join(", ");
    note(
      "keys",
      `keys of ${unreadableAccounts.length} account(s) are not readable without the sudo rule: ${names}`,
    );
  } else if (!complete && readAny) {
    note("keys", cut);
  }

  return {
    entity: ctx.entity,
    collectedAt: ctx.now.toISOString(),
    os,
    packageManager,
    updates,
    reboot,
    accounts,
    keys,
    unreadable,
  };
};
