// Pi-hole v6 field shapes live here and nowhere else (research R3: an assumption until a live read,
// W3-OC-3). Local host records are strings `<ip> <name>[ <alias>...]`; CNAME records are strings
// `<name>,<target>[,<ttl>]`. A parse failure is `unparseable`, never a guess.
import { type DnsRecord, NetworkError } from "@infra-plane/core";

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6 = /^[0-9a-fA-F:]+$/;
export const isIpv4 = (v: string): boolean => IPV4.test(v);
export const isIpv6 = (v: string): boolean => v.includes(":") && v.length <= 45 && IPV6.test(v);
export const NAME =
  /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

export interface LiveEntry {
  readonly record: DnsRecord;
  /** The entry as the server holds it, for the DELETE path. */
  readonly raw: string;
  /** False when the entry carries several names: it is listed, never edited. */
  readonly exact: boolean;
}

const unparseable = (): NetworkError =>
  new NetworkError("unparseable", "the DNS server answered in a form this adapter cannot read");

const strings = (v: unknown): string[] => {
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw unparseable();
  return v as string[];
};

/** `config.dns.hosts` of GET /api/config/dns/hosts. */
export const parseHosts = (body: unknown): LiveEntry[] => {
  const hosts = (body as { config?: { dns?: { hosts?: unknown } } } | null)?.config?.dns?.hosts;
  const out: LiveEntry[] = [];
  for (const raw of strings(hosts)) {
    const [ip, ...names] = raw.trim().split(/\s+/);
    if (!ip || names.length === 0) continue;
    const type = isIpv4(ip) ? "A" : isIpv6(ip) ? "AAAA" : null;
    if (type === null) continue;
    for (const name of names) {
      out.push({
        record: { name: name.toLowerCase(), type, value: ip },
        raw,
        exact: names.length === 1,
      });
    }
  }
  return out;
};

/** `config.dns.cnameRecords` of GET /api/config/dns/cnameRecords. */
export const parseCnames = (body: unknown): LiveEntry[] => {
  const list = (body as { config?: { dns?: { cnameRecords?: unknown } } } | null)?.config?.dns
    ?.cnameRecords;
  const out: LiveEntry[] = [];
  for (const raw of strings(list)) {
    const [name, target, ttl] = raw.trim().split(",");
    if (!name || !target) continue;
    out.push({
      record: { name: name.toLowerCase(), type: "CNAME", value: target.toLowerCase() },
      raw,
      exact: ttl === undefined,
    });
  }
  return out;
};

/** The sid of POST /api/auth. */
export const parseSid = (body: unknown): string => {
  const s = (body as { session?: { valid?: unknown; sid?: unknown } } | null)?.session;
  if (!s || s.valid !== true || typeof s.sid !== "string" || s.sid === "") throw unparseable();
  return s.sid;
};
