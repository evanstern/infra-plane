// Agent keys (ADR-0013): per-agent bearer credentials for the MCP surface.
// The raw key is returned once at creation; the store keeps only its SHA-256 and a prefix.
//
// Key format: "ipk_" + 8-char prefix + "_" + 32 base62 chars. The prefix is random too; it is
// stored in clear (field `prefix`, without "ipk_") so a key can be found and shown without the
// secret. Timestamps other than createdAt are ISO strings: record stores only revive createdAt.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { newId } from "../domain/ids.js";
import type { AuthzTier } from "../ports/authorization.js";
import { isPortError } from "../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../ports/record-store.js";
import { tierOfToolSet } from "./authz/tier.js";

export interface AgentKeyRecord extends StoredRecord {
  readonly name: string;
  /** The 8 random characters after "ipk_"; not secret. */
  readonly prefix: string;
  /** SHA-256 hex of the full raw key. */
  readonly secretHash: string;
  /** Subject of the operator who created the key. */
  readonly createdBy: string;
  readonly revokedAt: string | null;
  readonly lastUsedAt: string | null;
  /** Tool-set id (ADR-0022); absent in records made before it existed, which reads as null. */
  readonly toolSet?: string | null;
  /** Gateway upstream names the key may reach, or `*` (spec 077 D4); absent on old records. */
  readonly upstreams?: readonly string[];
  /** Repositories the key may open fix pull requests against (spec 117 D2); absent or empty: all. */
  readonly prRepos?: readonly string[];
  /** What the key may do whatever its tool set lists (spec 113 D7); absent on old records. */
  readonly tier?: AuthzTier;
}

/** The public view of a key: everything except the hash. */
export interface AgentKeyView {
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly createdBy: string;
  readonly createdAt: Date;
  readonly revokedAt: string | null;
  readonly lastUsedAt: string | null;
  /** The key's tool-set id; null means the default agent set. */
  readonly toolSet: string | null;
  /** Gateway upstreams the key may reach: names, or `*`. Absent or empty means none (spec 077 D4). */
  readonly upstreams?: readonly string[];
  /** Repositories the key may open fix pull requests against; empty means the deployment list. */
  readonly prRepos?: readonly string[];
  /** The key's tier; a key made before tiers reads as the tier its tool set already allowed. */
  readonly tier: AuthzTier;
}

export interface AgentKeyService {
  /** Returns the raw key once; it is never retrievable again. */
  create(
    name: string,
    createdBy: string,
    toolSet?: string | null,
    upstreams?: readonly string[],
    prRepos?: readonly string[],
    /** Default `read-only` (spec 113 D7). */
    tier?: AuthzTier,
  ): Promise<{ key: AgentKeyView; secret: string }>;
  list(): Promise<AgentKeyView[]>;
  /** Sets the tier of a key; null when the id is unknown. */
  setTier(id: string, tier: AuthzTier): Promise<AgentKeyView | null>;
  /** Idempotent: revoking a revoked key returns it unchanged. Null when the id is unknown. */
  revoke(id: string): Promise<AgentKeyView | null>;
  /** The key's record when the raw key is valid and not revoked, else null. */
  verify(rawKey: string): Promise<AgentKeyView | null>;
}

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const KEY_RE = /^ipk_([0-9A-Za-z]{8})_([0-9A-Za-z]{32})$/;
const TOUCH_INTERVAL_MS = 60_000;
const MAX_NAME = 100;
const LIST_PAGE = 200;

/** Unbiased base62 via rejection sampling (bytes >= 248 are discarded). */
export const randomBase62 = (length: number): string => {
  let out = "";
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < 248 && out.length < length) out += BASE62[b % 62];
    }
  }
  return out;
};

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

const toView = (r: AgentKeyRecord): AgentKeyView => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  createdBy: r.createdBy,
  createdAt: r.createdAt,
  revokedAt: r.revokedAt,
  lastUsedAt: r.lastUsedAt,
  toolSet: r.toolSet ?? null,
  upstreams: r.upstreams ?? [],
  prRepos: r.prRepos ?? [],
  tier: r.tier ?? tierOfToolSet(r.toolSet ?? null),
});

export class AgentKeyNameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentKeyNameError";
  }
}

export const createAgentKeyService = (
  store: RecordStorePort,
  clock: () => Date = () => new Date(),
): AgentKeyService => {
  const touch = async (r: AgentKeyRecord): Promise<void> => {
    const now = clock();
    if (r.lastUsedAt && now.getTime() - Date.parse(r.lastUsedAt) < TOUCH_INTERVAL_MS) return;
    const next: AgentKeyRecord = { ...r, version: r.version + 1, lastUsedAt: now.toISOString() };
    try {
      await store.compareAndSet("agent-key", r.id, r.version, next);
    } catch (err) {
      // A concurrent request already touched it; the timestamp is advisory.
      if (!isPortError(err, "VersionConflict")) throw err;
    }
  };

  return {
    async create(
      name,
      createdBy,
      toolSet = null,
      upstreams = [],
      prRepos = [],
      tier = "read-only",
    ) {
      const trimmed = name.trim();
      if (trimmed === "" || trimmed.length > MAX_NAME) {
        throw new AgentKeyNameError(`key name must be 1 to ${MAX_NAME} characters`);
      }
      const prefix = randomBase62(8);
      const secret = `ipk_${prefix}_${randomBase62(32)}`;
      const record: AgentKeyRecord = {
        id: newId("agent-key"),
        version: 1,
        createdAt: clock(),
        name: trimmed,
        prefix,
        secretHash: sha256(secret),
        createdBy,
        revokedAt: null,
        lastUsedAt: null,
        toolSet,
        upstreams: [...new Set(upstreams.map((u) => u.trim()).filter((u) => u !== ""))],
        prRepos: [...new Set(prRepos.map((u) => u.trim()).filter((u) => u !== ""))],
        tier,
      };
      await store.put("agent-key", record);
      return { key: toView(record), secret };
    },

    async list() {
      const out: AgentKeyView[] = [];
      let cursor: string | undefined;
      do {
        const page = await store.query<AgentKeyRecord>(
          "agent-key",
          {},
          cursor === undefined ? { limit: LIST_PAGE } : { limit: LIST_PAGE, cursor },
        );
        out.push(...page.items.map(toView));
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      return out;
    },

    async setTier(id, tier) {
      for (;;) {
        const current = await store.get<AgentKeyRecord>("agent-key", id);
        if (!current) return null;
        const next: AgentKeyRecord = { ...current, version: current.version + 1, tier };
        try {
          await store.compareAndSet("agent-key", id, current.version, next);
          return toView(next);
        } catch (err) {
          if (!isPortError(err, "VersionConflict")) throw err;
        }
      }
    },

    async revoke(id) {
      for (;;) {
        const current = await store.get<AgentKeyRecord>("agent-key", id);
        if (!current) return null;
        if (current.revokedAt !== null) return toView(current);
        const next: AgentKeyRecord = {
          ...current,
          version: current.version + 1,
          revokedAt: clock().toISOString(),
        };
        try {
          await store.compareAndSet("agent-key", id, current.version, next);
          return toView(next);
        } catch (err) {
          // A touch raced the revoke; re-read and try again.
          if (!isPortError(err, "VersionConflict")) throw err;
        }
      }
    },

    async verify(rawKey) {
      const m = KEY_RE.exec(rawKey);
      if (!m?.[1]) return null;
      const presented = Buffer.from(sha256(rawKey), "hex");
      const { items } = await store.query<AgentKeyRecord>(
        "agent-key",
        { where: { prefix: m[1] } },
        { limit: 10 },
      );
      let match: AgentKeyRecord | null = null;
      for (const r of items) {
        const stored = Buffer.from(r.secretHash, "hex");
        if (stored.length === presented.length && timingSafeEqual(stored, presented)) match = r;
      }
      if (!match || match.revokedAt !== null) return null;
      await touch(match);
      return toView(match);
    },
  };
};
