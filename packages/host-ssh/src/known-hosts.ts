// Strict host-key checking against an OpenSSH known_hosts file. A host with no entry is refused,
// as is a host whose entries do not include the presented key: the adapter never trusts on first
// use and never learns a key. Plain and hashed (`|1|salt|hash`) host fields are supported;
// patterns, negation, markers and certificate authorities are not, and such lines are ignored.
import { createHmac } from "node:crypto";

interface Entry {
  readonly match: (host: string) => boolean;
  readonly key: Buffer;
}

const hostForms = (address: string, port: number): string[] =>
  port === 22 ? [address] : [`[${address}]:${port}`];

const parseHostField = (field: string): ((host: string) => boolean) | null => {
  if (field.startsWith("|1|")) {
    const [, , salt, hash] = field.split("|");
    if (!salt || !hash) return null;
    const saltBuf = Buffer.from(salt, "base64");
    const hashBuf = Buffer.from(hash, "base64");
    return (host) => {
      const h = createHmac("sha1", saltBuf).update(host).digest();
      return h.length === hashBuf.length && h.equals(hashBuf);
    };
  }
  const names = new Set(field.split(",").map((n) => n.toLowerCase()));
  return (host) => names.has(host.toLowerCase());
};

export const parseKnownHosts = (text: string): Entry[] => {
  const entries: Entry[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith("@")) continue;
    const [hosts, , body] = line.split(/\s+/);
    if (!hosts || !body) continue;
    const match = parseHostField(hosts);
    if (!match) continue;
    entries.push({ match, key: Buffer.from(body, "base64") });
  }
  return entries;
};

export type HostKeyStatus = "match" | "mismatch" | "unknown";

export const checkHostKey = (
  entries: readonly Entry[],
  address: string,
  port: number,
  presented: Buffer,
): HostKeyStatus => {
  const forms = hostForms(address, port);
  const own = entries.filter((e) => forms.some((f) => e.match(f)));
  if (own.length === 0) return "unknown";
  return own.some((e) => e.key.length === presented.length && e.key.equals(presented))
    ? "match"
    : "mismatch";
};
