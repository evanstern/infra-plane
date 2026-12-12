// Vaultwarden secret source (spec 057 R1): reads metadata through `bw serve`, the Bitwarden CLI's
// local REST API that the operator runs unlocked. Read-only: only GET /list/object/items and
// GET /list/object/folders. Each item is mapped to name, folder and times the moment it is parsed;
// passwords, notes, custom fields, TOTP, usernames and URIs are never copied, kept or logged, and
// no error message echoes a response body. Response field names are recorded as assumptions in
// specs/057-secret-inventory/deviations.md to verify against a live `bw serve`.
import {
  PortError,
  type SecretListing,
  type SecretMeta,
  type SecretSourceDescription,
  type SecretSourcePort,
} from "@infra-plane/core";

export interface VaultwardenOptions {
  /** The source id from configuration. */
  readonly id: string;
  /** Origin of `bw serve`, for example "http://127.0.0.1:8087". */
  readonly url: string;
  /** Sent as `Authorization: Bearer <token>` when set (a fronting proxy). */
  readonly token?: string;
}

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const time = (v: unknown): string | null => {
  const s = text(v);
  return s !== null && !Number.isNaN(Date.parse(s)) ? s : null;
};

export const createVaultwardenSecretSource = (opts: VaultwardenOptions): SecretSourcePort => {
  const base = new URL(opts.url);
  const prefix = base.pathname.replace(/\/+$/, "");
  const description: SecretSourceDescription = {
    id: opts.id,
    kind: "vaultwarden",
    roles: ["manager"],
  };

  /** One GET; returns the `data.data` array. Failures leave as PortError, never with a body. */
  const getList = async (route: string, deadline: Date): Promise<unknown[]> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", `${opts.id} read past its deadline`);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    let res: Response;
    try {
      res = await fetch(new URL(`${prefix}${route}`, base.origin), {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(remaining),
      });
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new PortError(
        "Unreachable",
        `${opts.id} unreachable: ${timedOut ? "timed out" : "connection failed"}`,
      );
    }
    if (res.status === 401 || res.status === 403)
      throw new PortError("Forbidden", `${opts.id} refused the credential`);
    if (res.status >= 500) throw new PortError("Unreachable", `${opts.id} answered ${res.status}`);
    if (res.status < 200 || res.status >= 300)
      throw new PortError("Invalid", `${opts.id} answered ${res.status} for ${route}`);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new PortError("Invalid", `${opts.id} returned an unreadable response`);
    }
    const envelope = body as { success?: unknown; data?: { data?: unknown } } | null;
    if (envelope && envelope.success === false)
      // A locked or unauthenticated vault; the vendor message is dropped.
      throw new PortError("Unreachable", `${opts.id} reports the vault is not available`);
    const list = envelope?.data?.data;
    if (!Array.isArray(list))
      throw new PortError("Invalid", `${opts.id} returned an unexpected response shape`);
    return list as unknown[];
  };

  return {
    describe: () => ({ ...description, roles: [...description.roles] }),
    async list(deadline): Promise<SecretListing> {
      const [rawFolders, rawItems] = [
        await getList("/list/object/folders", deadline),
        await getList("/list/object/items", deadline),
      ];
      const folders = new Map<string, string>();
      for (const f of rawFolders) {
        const o = f as { id?: unknown; name?: unknown } | null;
        const id = text(o?.id);
        const name = text(o?.name);
        if (id !== null && name !== null) folders.set(id, name);
      }
      const secrets: SecretMeta[] = [];
      let nameless = 0;
      for (const raw of rawItems) {
        // Read the four metadata fields and let the rest of the item go out of scope.
        const o = (raw ?? {}) as {
          name?: unknown;
          folderId?: unknown;
          creationDate?: unknown;
          revisionDate?: unknown;
        };
        const name = text(o.name);
        if (name === null) {
          nameless++;
          continue;
        }
        const folderId = text(o.folderId);
        secrets.push({
          sourceId: opts.id,
          name,
          folder: folderId === null ? null : (folders.get(folderId) ?? null),
          createdAt: time(o.creationDate),
          revisedAt: time(o.revisionDate),
        });
      }
      return {
        secrets,
        references: [],
        issues:
          nameless > 0
            ? [
                {
                  code: "partial",
                  message: `${nameless} item${nameless === 1 ? "" : "s"} without a name ${nameless === 1 ? "was" : "were"} skipped`,
                },
              ]
            : [],
      };
    },
  };
};
export { createVaultwardenRootSecret, parseRootRef, type VaultwardenRootOptions } from "./root.js";
