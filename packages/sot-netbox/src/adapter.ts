// The NetBox source-of-truth adapter (spec 129 R8, ADR-0120). Read only: GET requests with
// `Authorization: Token <token>`; the token is named by an environment variable, read at call time
// and never put in a message, log or return value. Devices, virtual machines, IP addresses,
// interfaces and prefixes are read page by page (`limit` and `offset`) and joined into the port's
// devices (name, MACs, addresses, role, site, ref) and prefixes. Needs a read-only API token.
import {
  normalizeMac,
  PortError,
  type SotDevice,
  type SotInventory,
  type SourceOfTruthPort,
} from "@infra-plane/core";

export interface NetboxOptions {
  readonly instance: string;
  /** The base URL, for example `https://netbox.example.internal`. */
  readonly url: string;
  /** The name of the environment variable that holds the API token. */
  readonly tokenEnv: string;
  readonly fetch?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Rows per page. Default 200. */
  readonly pageSize?: number;
}

type Row = Record<string, unknown>;

const MAX_PAGES = 500;

const asRow = (v: unknown): Row | null => (v !== null && typeof v === "object" ? (v as Row) : null);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const nameOf = (v: unknown): string | null => text(asRow(v)?.name) ?? text(asRow(v)?.display);
const bare = (address: string): string => address.split("/")[0] ?? address;

export const createNetboxSourceOfTruth = (opts: NetboxOptions): SourceOfTruthPort => {
  const base = opts.url.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const env = opts.env ?? process.env;
  const pageSize = opts.pageSize ?? 200;

  const get = async (path: string, token: string, deadline: Date): Promise<unknown> => {
    const ms = deadline.getTime() - Date.now();
    if (ms <= 0)
      throw new PortError("Unreachable", "the NetBox read did not finish before its deadline");
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method: "GET",
        headers: { accept: "application/json", authorization: `Token ${token}` },
        signal: AbortSignal.timeout(ms),
      });
    } catch {
      throw new PortError("Unreachable", "NetBox could not be reached");
    }
    if (res.status === 401 || res.status === 403) {
      throw new PortError(
        "Forbidden",
        "NetBox refused the token; it needs read rights on DCIM, IPAM and virtualization",
      );
    }
    if (res.status === 404) throw new PortError("NotFound", "NetBox has no such endpoint");
    if (res.status < 200 || res.status >= 300)
      throw new PortError("Unreachable", `NetBox answered ${res.status}`);
    try {
      return await res.json();
    } catch {
      throw new PortError("Unreachable", "NetBox answered in a form this adapter cannot read");
    }
  };

  const all = async (path: string, token: string, deadline: Date): Promise<Row[]> => {
    const out: Row[] = [];
    let offset = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const body = asRow(
        await get(`${path}${sep}limit=${pageSize}&offset=${offset}`, token, deadline),
      );
      const results = body?.results;
      if (!Array.isArray(results)) {
        throw new PortError("Unreachable", "NetBox answered in a form this adapter cannot read");
      }
      for (const r of results) {
        const row = asRow(r);
        if (row) out.push(row);
      }
      offset += results.length;
      if (body?.next === null || body?.next === undefined || results.length === 0) break;
    }
    return out;
  };

  return {
    instance: opts.instance,
    kind: "netbox",
    async importInventory(deadline): Promise<SotInventory> {
      if (deadline.getTime() <= Date.now()) {
        throw new PortError("Unreachable", "the NetBox read did not finish before its deadline");
      }
      const token = env[opts.tokenEnv];
      if (!token) throw new PortError("Forbidden", "NetBox refused the token; none is configured");
      const [devices, vms, addresses, interfaces, prefixes] = [
        await all("/api/dcim/devices/", token, deadline),
        await all("/api/virtualization/virtual-machines/", token, deadline),
        await all("/api/ipam/ip-addresses/", token, deadline),
        await all("/api/dcim/interfaces/", token, deadline),
        await all("/api/ipam/prefixes/", token, deadline),
      ];
      const byRef = new Map<
        string,
        {
          name: string;
          role: string | null;
          site: string | null;
          macs: Set<string>;
          ips: Set<string>;
        }
      >();
      const add = (kind: "device" | "vm", r: Row): void => {
        const id = r.id;
        const name = text(r.name);
        if ((typeof id !== "number" && typeof id !== "string") || name === null) return;
        const e = {
          name,
          role: nameOf(r.role) ?? nameOf(r.device_role),
          site: nameOf(r.site),
          macs: new Set<string>(),
          ips: new Set<string>(),
        };
        for (const k of ["primary_ip4", "primary_ip6", "primary_ip"]) {
          const a = text(asRow(r[k])?.address);
          if (a) e.ips.add(bare(a));
        }
        byRef.set(`${kind}:${id}`, e);
      };
      for (const d of devices) add("device", d);
      for (const v of vms) add("vm", v);

      for (const i of interfaces) {
        const id = asRow(i.device)?.id;
        const e = byRef.get(`device:${String(id)}`);
        if (!e) continue;
        const mac = normalizeMac(
          text(i.mac_address) ?? text(asRow(i.primary_mac_address)?.mac_address),
        );
        if (mac) e.macs.add(mac);
      }
      for (const a of addresses) {
        const address = text(a.address);
        const obj = asRow(a.assigned_object);
        if (!address || !obj) continue;
        const dev = asRow(obj.device)?.id;
        const vm = asRow(obj.virtual_machine)?.id;
        const e =
          dev !== undefined
            ? byRef.get(`device:${String(dev)}`)
            : vm !== undefined
              ? byRef.get(`vm:${String(vm)}`)
              : undefined;
        e?.ips.add(bare(address));
      }

      const out: SotDevice[] = [...byRef.entries()].map(([ref, e]) => ({
        name: e.name,
        macs: [...e.macs].sort(),
        ips: [...e.ips].sort(),
        role: e.role,
        site: e.site,
        ref,
      }));
      return {
        devices: out.sort((a, b) => (a.ref < b.ref ? -1 : 1)),
        prefixes: prefixes
          .map((p) => ({ cidr: text(p.prefix) ?? "", description: text(p.description) ?? "" }))
          .filter((p) => p.cidr !== ""),
      };
    },
  };
};
