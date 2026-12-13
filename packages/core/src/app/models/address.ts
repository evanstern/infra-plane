// The address classifier (spec 122 D3): is an endpoint on a private address? Private means
// loopback, RFC 1918, link-local, IPv6 unique-local, and CGNAT 100.64.0.0/10 (tailnets). A host
// name counts as local only when it resolves, and every address it resolves to is private; a name
// that cannot be resolved is not local. DNS is injected, so tests need no network.

/** Resolves a host name to its addresses; rejects or returns [] when it cannot. */
export type HostResolver = (host: string) => Promise<readonly string[]>;

const v4Parts = (s: string): number[] | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
};

/** Eight 16-bit groups of an IPv6 address, or null when `s` is not one. */
const v6Groups = (raw: string): number[] | null => {
  const s = raw.split("%")[0] ?? "";
  if (!s.includes(":")) return null;
  let head = s;
  let tail4: number[] = [];
  const lastColon = s.lastIndexOf(":");
  const maybeV4 = v4Parts(s.slice(lastColon + 1));
  if (maybeV4) {
    head = s.slice(0, lastColon + 1);
    tail4 = [
      (maybeV4[0] as number) * 256 + (maybeV4[1] as number),
      (maybeV4[2] as number) * 256 + (maybeV4[3] as number),
    ];
    if (!head.endsWith("::")) head = head.slice(0, -1);
  }
  const halves = head.split("::");
  if (halves.length > 2) return null;
  const toGroups = (h: string): number[] | null => {
    if (h === "") return [];
    const out: number[] = [];
    for (const g of h.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };
  const left = toGroups(halves[0] ?? "");
  if (!left) return null;
  if (halves.length === 1) {
    const all = [...left, ...tail4];
    return all.length === 8 ? all : null;
  }
  const right = toGroups(halves[1] ?? "");
  if (!right) return null;
  const fill = 8 - left.length - right.length - tail4.length;
  if (fill < 1) return null;
  return [...left, ...new Array<number>(fill).fill(0), ...right, ...tail4];
};

const privateV4 = ([a, b]: number[]): boolean =>
  a === 127 ||
  a === 10 ||
  (a === 172 && (b as number) >= 16 && (b as number) <= 31) ||
  (a === 192 && b === 168) ||
  (a === 169 && b === 254) ||
  (a === 100 && (b as number) >= 64 && (b as number) <= 127);

/** True for a literal private address; false for a public one or anything not an address. */
export const isPrivateAddress = (addr: string): boolean => {
  const v4 = v4Parts(addr);
  if (v4) return privateV4(v4);
  const g = v6Groups(addr);
  if (!g) return false;
  // ::1 loopback
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;
  const first = g[0] as number;
  // fc00::/7 unique local, fe80::/10 link-local
  if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80) return true;
  // ::ffff:a.b.c.d (IPv4-mapped)
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return privateV4([(g[6] as number) >> 8, (g[6] as number) & 255]);
  }
  return false;
};

export const isAddressLiteral = (host: string): boolean =>
  v4Parts(host) !== null || v6Groups(host) !== null;

export interface AddressVerdict {
  readonly local: boolean;
  /** Names the address that decided, or why the host is not local. */
  readonly note: string;
}

/** The host of a URL without brackets; null when the URL does not parse. */
export const hostOfUrl = (url: string): string | null => {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return null;
  }
};

/** Classifies the host of `url`. Resolves a name; every address must be private. */
export const classifyUrl = async (url: string, resolve: HostResolver): Promise<AddressVerdict> => {
  const host = hostOfUrl(url);
  if (host === null) return { local: false, note: "not a URL" };
  if (isAddressLiteral(host)) {
    return isPrivateAddress(host)
      ? { local: true, note: `${host} is a private address` }
      : { local: false, note: `${host} is not a private address` };
  }
  if (host === "localhost") return { local: true, note: "localhost is a loopback address" };
  let addrs: readonly string[];
  try {
    addrs = await resolve(host);
  } catch {
    return { local: false, note: `${host} could not be resolved` };
  }
  if (addrs.length === 0) return { local: false, note: `${host} could not be resolved` };
  const pub = addrs.find((a) => !isPrivateAddress(a));
  if (pub !== undefined)
    return { local: false, note: `${host} resolves to ${pub}, not a private address` };
  return { local: true, note: `${host} resolves to ${addrs.join(", ")}` };
};
