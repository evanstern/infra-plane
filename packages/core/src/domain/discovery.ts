// Pure rules of network discovery (spec 129, ADR-0120): device keys, subnet arithmetic, the
// fingerprint an ignore holds, and the device and scan records. No I/O and no clock.
import { createHash } from "node:crypto";
import type { DeviceState } from "@infra-plane/contracts";
import { normalizeMac } from "../ports/discovery.js";
import type { StoredRecord } from "../ports/record-store.js";

/** A MAC as a device key: `aa-bb-cc-dd-ee-ff`. Null when `mac` is not a MAC. */
export const keyOfMac = (mac: string): string | null =>
  normalizeMac(mac)?.replaceAll(":", "-") ?? null;

/** The key of a device: its MAC, else `ip-<address>`. Null when neither is usable. */
export const deviceKeyOf = (mac: string | null, ip: string | null): string | null => {
  if (mac !== null) {
    const k = keyOfMac(mac);
    if (k !== null) return k;
  }
  return ip !== null && ip !== "" ? `ip-${ip.toLowerCase()}` : null;
};

export const macOfKey = (key: string): string | null =>
  /^[0-9a-f]{2}(-[0-9a-f]{2}){5}$/.test(key) ? key.replaceAll("-", ":") : null;

export const ipv4ToInt = (ip: string): number | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return null;
  return (
    (parts[0] as number) * 2 ** 24 +
    (parts[1] as number) * 2 ** 16 +
    (parts[2] as number) * 256 +
    (parts[3] as number)
  );
};

export interface Cidr {
  readonly base: number;
  readonly prefix: number;
}

export const parseCidr = (text: string): Cidr | null => {
  const [addr, len] = text.split("/");
  if (addr === undefined || len === undefined) return null;
  const base = ipv4ToInt(addr);
  const prefix = Number(len);
  if (base === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const size = 2 ** (32 - prefix);
  return { base: Math.floor(base / size) * size, prefix };
};

export const inCidr = (ip: string, cidr: string): boolean => {
  const c = parseCidr(cidr);
  const n = ipv4ToInt(ip);
  if (c === null || n === null) return false;
  return n >= c.base && n < c.base + 2 ** (32 - c.prefix);
};

/** True when `inner` is the same network as `outer` or inside it. */
export const cidrWithin = (inner: string, outer: string): boolean => {
  const a = parseCidr(inner);
  const b = parseCidr(outer);
  if (a === null || b === null) return false;
  return a.prefix >= b.prefix && a.base >= b.base && a.base < b.base + 2 ** (32 - b.prefix);
};

export const sortedPorts = (ports: readonly number[]): number[] =>
  [...new Set(ports)].sort((a, b) => a - b);

/** What an ignore holds: the device key and, once a scan saw them, the open ports. */
export const deviceFingerprint = (key: string, ports: readonly number[] | null): string =>
  createHash("sha256")
    .update(`${key}|${ports === null ? "-" : sortedPorts(ports).join(",")}`)
    .digest("hex")
    .slice(0, 32);

/** Says what changed between the ports an ignore saw and the ports now seen. */
export const portsChange = (before: readonly number[] | null, after: readonly number[]): string => {
  const was = new Set(before ?? []);
  const opened = after.filter((p) => !was.has(p));
  const closed = [...was].filter((p) => !after.includes(p));
  const parts: string[] = [];
  if (before === null) parts.push(`a scan now saw open ports ${after.join(", ") || "(none)"}`);
  else {
    if (opened.length > 0) parts.push(`opened ports ${opened.join(", ")}`);
    if (closed.length > 0) parts.push(`closed ports ${closed.join(", ")}`);
  }
  return parts.join("; ") || "its fingerprint changed";
};

/** A stored discovered device. Times are ISO strings: stores revive only `createdAt` as a Date. */
export interface DeviceRecord extends StoredRecord {
  /** The device key. */
  readonly id: string;
  readonly state: DeviceState;
  /** Retired: forgotten, or now accounted for. A later sighting starts a new record. */
  readonly removed: boolean;
  readonly mac: string | null;
  readonly ip: string | null;
  readonly hostname: string | null;
  readonly vendor: string | null;
  /** Open ports a scan saw; null when none has. */
  readonly ports: readonly number[] | null;
  readonly sources: readonly string[];
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly fingerprint: string;
  /** The name the operator gave it when adopting. */
  readonly name: string | null;
  readonly ignoredReason: string | null;
  readonly ignoredAt: string | null;
  readonly ignoredBy: string | null;
  /** The ports an ignore saw, to say what changed when it returns. */
  readonly ignoredPorts: readonly number[] | null;
  readonly returnedBecause: string | null;
  readonly adoptedAt: string | null;
  readonly adoptedBy: string | null;
  readonly catalogName: string | null;
}

/** One applied scan, for the Timeline and the Settings page. */
export interface ScanRecord extends StoredRecord {
  readonly planId: string;
  readonly subnet: string;
  readonly instance: string;
  readonly probes: readonly string[];
  readonly found: number;
  readonly at: string;
}
