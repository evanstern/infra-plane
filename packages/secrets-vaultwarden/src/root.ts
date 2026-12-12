// Vaultwarden root-secret source (spec 115 D3, ADR-0101): reads one field of one item through the
// operator's `bw serve` endpoint, for the credential broker. The ref name is `item/field`: the item
// is an id (a UUID) or an exact item name, the field is `password` (the default), `username`,
// `notes` or the name of a custom field. The value is returned to the caller and held nowhere else;
// no error message echoes a response body, an item name's contents or a field value. Read only:
// GET /object/item/{id} and GET /list/object/items?search=.
import { PortError, type RootSecretPort, type RootSecretRef } from "@infra-plane/core";

export interface VaultwardenRootOptions {
  /** Origin of `bw serve`, for example "http://127.0.0.1:8087". */
  readonly url: string;
  /** Sent as `Authorization: Bearer <token>` when set (a fronting proxy). */
  readonly token?: string;
  /** Test seam: replaces the global fetch. */
  readonly fetch?: typeof fetch;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface BwItem {
  readonly name?: unknown;
  readonly notes?: unknown;
  readonly login?: { readonly username?: unknown; readonly password?: unknown } | null;
  readonly fields?: readonly { readonly name?: unknown; readonly value?: unknown }[] | null;
}

/** `item/field`: the field is what follows the last slash; a ref with no slash reads `password`. */
export const parseRootRef = (name: string): { item: string; field: string } | null => {
  const slash = name.lastIndexOf("/");
  const item = slash < 0 ? name : name.slice(0, slash);
  const field = slash < 0 ? "password" : name.slice(slash + 1);
  return item === "" || field === "" ? null : { item, field };
};

const fieldOf = (item: BwItem, field: string): string | null => {
  const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
  if (field === "password") return text(item.login?.password);
  if (field === "username") return text(item.login?.username);
  if (field === "notes") return text(item.notes);
  const custom = (item.fields ?? []).find((f) => f.name === field);
  return text(custom?.value);
};

export const createVaultwardenRootSecret = (opts: VaultwardenRootOptions): RootSecretPort => {
  const base = new URL(opts.url);
  const prefix = base.pathname.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;

  const get = async (route: string, deadline: Date): Promise<unknown> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", "root secret read past its deadline");
    const headers: Record<string, string> = { Accept: "application/json" };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    let res: Response;
    try {
      res = await doFetch(new URL(`${prefix}${route}`, base.origin), {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(remaining),
      });
    } catch {
      throw new PortError("Unreachable", "the vault is unreachable");
    }
    if (res.status === 401 || res.status === 403) {
      throw new PortError("Forbidden", "the vault refused the credential");
    }
    if (res.status === 404) throw new PortError("NotFound", "the vault has no such item");
    if (res.status < 200 || res.status >= 300) {
      throw new PortError("Unreachable", `the vault answered ${res.status}`);
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new PortError("Invalid", "the vault returned an unreadable response");
    }
    const envelope = body as { success?: unknown; data?: unknown } | null;
    // A locked or signed-out vault; the vendor message is dropped.
    if (envelope?.success === false) {
      throw new PortError("Unreachable", "the vault reports it is not available");
    }
    return envelope?.data;
  };

  return {
    name: "vaultwarden",
    async read(ref: RootSecretRef, deadline: Date): Promise<string> {
      const parsed = parseRootRef(ref.name);
      if (parsed === null) throw new PortError("Invalid", "a vault ref is item/field");
      let item: BwItem | undefined;
      if (UUID.test(parsed.item)) {
        item = (await get(`/object/item/${parsed.item}`, deadline)) as BwItem | undefined;
      } else {
        const listed = (await get(
          `/list/object/items?search=${encodeURIComponent(parsed.item)}`,
          deadline,
        )) as { data?: unknown } | undefined;
        const items = Array.isArray(listed?.data) ? (listed.data as BwItem[]) : [];
        const exact = items.filter((i) => i.name === parsed.item);
        if (exact.length > 1) {
          throw new PortError("Invalid", "more than one vault item has that name; use its id");
        }
        item = exact[0];
      }
      if (item === undefined || item === null) {
        throw new PortError("NotFound", "the vault has no such item");
      }
      const value = fieldOf(item, parsed.field);
      if (value === null) throw new PortError("NotFound", "the vault item has no such field");
      return value;
    },
  };
};
