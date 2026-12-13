// Proxmox VE credential broker (spec 115 D2, ADR-0101). Mints a privilege-separated API token
// under the root user for one action: `POST /access/users/{userid}/token/{tokenid}` with `expire`
// set to the lifetime, the configured role granted to that token on each path of the plan
// (`PUT /access/acl`), and `DELETE` of the token when the action ends. The root value is read from
// the root-secret port for one call and dropped. A token this adapter did not create (its name does
// not start with `ip-`) is never deleted. The value of a minted token is returned only inside an
// IssuedCredential and never put in an error message.
import { randomBytes } from "node:crypto";
import {
  type CredentialBrokerPort,
  type CredentialRequest,
  createIssuedCredential,
  type IssuedCredential,
  isPortError,
  PortError,
  type RootSecretPort,
  type RootSecretRef,
} from "@infra-plane/core";
import { createPveClient, type PveClient } from "@infra-plane/hypervisor-proxmox";

export interface ProxmoxBrokerOptions {
  /** Origin of the API, for example "https://pve.example.internal:8006". */
  readonly baseUrl: string;
  /** PEM bundle that signed the server certificate. */
  readonly ca?: string;
  readonly insecureTls?: boolean;
  readonly timeoutMs?: number;
  /** The role granted to each minted token on the plan's paths (IP_BROKER_PVE_ROLE). */
  readonly role: string;
  /** Where the root token comes from: a value of the form `user@realm!name=secret`. */
  readonly root: RootSecretPort;
  readonly rootRef: RootSecretRef;
  readonly clock?: () => Date;
}

/** Tokens this adapter creates are named `ip-<12 hex>`; revoke touches no other. */
const TOKEN_PREFIX = "ip-";
const ROOT_VALUE = /^([^!=\s]+@[^!=\s]+)!([^=\s]+)=(\S+)$/;
const FULL_TOKEN_ID = /^([^!=\s]+@[^!=\s]+)!(ip-[0-9a-f]{12})$/;
const ROLE = /^[A-Za-z0-9._-]{1,64}$/;
const ACL_PATH = /^\/[A-Za-z0-9._/-]{0,200}$/;
const MIN_TTL_SECONDS = 1;

export const createProxmoxBroker = (opts: ProxmoxBrokerOptions): CredentialBrokerPort => {
  if (!ROLE.test(opts.role)) throw new Error("the broker role must be a Proxmox role name");
  const clock = opts.clock ?? (() => new Date());

  /** The client signed in as the root token, for one call. */
  const rootClient = async (deadline: Date): Promise<{ client: PveClient; userid: string }> => {
    const raw = await opts.root.read(opts.rootRef, deadline);
    const m = ROOT_VALUE.exec(raw.trim());
    if (!m) {
      throw new PortError(
        "Invalid",
        "the Proxmox root secret must be of the form user@realm!name=secret",
      );
    }
    const [, userid, name, secret] = m as unknown as [string, string, string, string];
    const remaining = Math.max(1, deadline.getTime() - Date.now());
    return {
      userid,
      client: createPveClient({
        baseUrl: opts.baseUrl,
        tokenId: `${userid}!${name}`,
        tokenSecret: secret,
        ...(opts.ca !== undefined ? { ca: opts.ca } : {}),
        ...(opts.insecureTls !== undefined ? { insecureTls: opts.insecureTls } : {}),
        timeoutMs: Math.min(opts.timeoutMs ?? 10_000, remaining),
      }),
    };
  };

  const pastDeadline = (deadline: Date, what: string): void => {
    if (deadline.getTime() <= Date.now()) {
      throw new PortError("Unreachable", `credential ${what} past its deadline`);
    }
  };

  return {
    name: "proxmox",
    kind: "proxmox",
    capabilities: () => ({ mints: true, maxTtlSeconds: null }),

    async issue(req: CredentialRequest, deadline: Date): Promise<IssuedCredential> {
      pastDeadline(deadline, "issue");
      if (req.target.kind !== "proxmox") {
        throw new PortError("Invalid", "the Proxmox broker serves only proxmox credentials");
      }
      const { paths } = req.target;
      if (paths.length === 0 || !paths.every((p) => ACL_PATH.test(p))) {
        throw new PortError("Invalid", "a credential needs at least one valid ACL path");
      }
      const ttl = Math.max(MIN_TTL_SECONDS, Math.floor(req.ttlSeconds));
      const { client, userid } = await rootClient(deadline);
      const tokenName = `${TOKEN_PREFIX}${randomBytes(6).toString("hex")}`;
      const expire = Math.floor(clock().getTime() / 1000) + ttl;
      const created = (await client.post(
        `/access/users/${encodeURIComponent(userid)}/token/${tokenName}`,
        {
          expire,
          privsep: 1,
          comment: `infra-plane ${req.planId ?? "action"}`.slice(0, 100),
        },
      )) as { "full-tokenid"?: unknown; value?: unknown } | null;
      const fullId = `${userid}!${tokenName}`;
      const value = created?.value;
      if (typeof value !== "string" || value === "") {
        // The token exists but we cannot use it: end it and say why.
        await client
          .delete(`/access/users/${encodeURIComponent(userid)}/token/${tokenName}`)
          .catch(() => undefined);
        throw new PortError("Invalid", "Proxmox returned no token value");
      }
      try {
        for (const path of paths) {
          await client.put("/access/acl", {
            path,
            roles: opts.role,
            tokens: fullId,
            propagate: 1,
          });
        }
      } catch (e) {
        await client
          .delete(`/access/users/${encodeURIComponent(userid)}/token/${tokenName}`)
          .catch(() => undefined);
        throw e;
      }
      return createIssuedCredential(
        { id: fullId, kind: "proxmox", expiresAt: new Date(expire * 1000) },
        `${fullId}=${value}`,
      );
    },

    async revoke(id: string, deadline: Date): Promise<void> {
      pastDeadline(deadline, "revoke");
      const m = FULL_TOKEN_ID.exec(id);
      if (!m) throw new PortError("Invalid", "not a token this broker created");
      const [, userid, tokenName] = m as unknown as [string, string, string];
      const { client } = await rootClient(deadline);
      try {
        // Deleting a token removes its ACL entries with it.
        await client.delete(`/access/users/${encodeURIComponent(userid)}/token/${tokenName}`);
      } catch (e) {
        // Already gone (expired and cleaned up, or revoked twice) is the goal reached. PVE words
        // it as a 500 "no such token", which the client cannot tell from any other 500.
        if (isPortError(e, "NotFound")) return;
        if (e instanceof PortError && /no such token|does not exist/i.test(e.message)) return;
        throw e;
      }
    },
  };
};
