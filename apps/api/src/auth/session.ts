// Operator sessions (T029, research R9, data-model "Operator session").
//
// Storage: one record of type "session" per sign-in, id = newId("session"). The cookie carries a
// separate random 256-bit token; the record keeps only `tokenHash` = SHA-256(token) hex, and a
// request finds its session with store.query("session", { where: { tokenHash } }). A database
// reader therefore never sees a usable cookie value. The port has no delete, so sign-out writes
// `endedAt` (and pulls `expiresAt` to now) through compareAndSet.
//
// Timestamps other than createdAt are ISO strings: the PostgreSQL store revives only createdAt.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  type Actor,
  type Identity,
  isPortError,
  newId,
  type OperatorView,
  type RecordStorePort,
  type StoredRecord,
  sealToken,
} from "@infra-plane/core";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { ApiEnv } from "../env.js";
import { sendError } from "../errors.js";

export const SESSION_COOKIE = "ip_session";
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 60 * 1000;

export interface SessionRecord extends StoredRecord {
  /** SHA-256 hex of the cookie token. */
  readonly tokenHash: string;
  /** Per-session CSRF token, echoed by the UI in x-csrf-token (or form field `csrf`). */
  readonly csrfToken: string;
  readonly subject: string;
  readonly issuer: string;
  readonly displayName: string;
  /** The `name` or `preferred_username` claim; the actor's name on new audit entries (spec 099). */
  readonly name?: string;
  /** Kept only as the id_token_hint for the provider's end-session URL. */
  readonly idToken: string;
  /**
   * The provider's refresh token sealed with AES-256-GCM (spec 180 D7); present only when the
   * deployment keeps it. The plaintext is never stored, and sign-out removes this field.
   */
  readonly refreshTokenEnc?: string;
  readonly expiresAt: string;
  readonly lastSeenAt: string;
  readonly endedAt: string | null;
}

export interface SessionManager {
  create(identity: Identity): Promise<{ token: string; session: SessionRecord }>;
  /** The live session for a cookie token, or null. Touches lastSeenAt at most once a minute. */
  resolve(token: string | undefined): Promise<SessionRecord | null>;
  end(session: SessionRecord): Promise<void>;
  setCookie(c: Context, token: string): void;
  clearCookie(c: Context): void;
  readCookie(c: Context): string | undefined;
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Cookies are Secure except when the public URL is plain http on a loopback host. */
export const cookieIsSecure = (publicUrl: string): boolean => {
  const u = new URL(publicUrl);
  if (u.protocol === "https:") return true;
  return !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
};

export const operatorActor = (s: SessionRecord): Actor => ({
  kind: "operator",
  subject: s.subject,
  issuer: s.issuer,
  ...(s.name === undefined || s.name === "" ? {} : { name: s.name }),
});

export const operatorView = (s: SessionRecord): OperatorView => ({
  subject: s.subject,
  issuer: s.issuer,
  displayName: s.displayName,
});

export const createSessionManager = (opts: {
  store: RecordStorePort;
  clock: () => Date;
  publicUrl: string;
  /** The key refresh tokens are sealed with (spec 180 D7); absent: a refresh token is dropped. */
  tokenKey?: Buffer;
}): SessionManager => {
  const { store, clock } = opts;
  const secure = cookieIsSecure(opts.publicUrl);

  const update = async (
    s: SessionRecord,
    patch: Partial<Pick<SessionRecord, "lastSeenAt" | "endedAt" | "expiresAt">>,
    dropRefreshToken = false,
  ): Promise<boolean> => {
    try {
      const { refreshTokenEnc: _drop, ...rest } = s;
      await store.compareAndSet<SessionRecord>("session", s.id, s.version, {
        ...(dropRefreshToken ? rest : s),
        ...patch,
        version: s.version + 1,
      });
      return true;
    } catch (err) {
      if (isPortError(err, "VersionConflict")) return false;
      throw err;
    }
  };

  return {
    async create(identity) {
      const now = clock();
      const token = randomBytes(32).toString("base64url");
      const id = newId("session");
      const session: SessionRecord = {
        id,
        version: 1,
        createdAt: now,
        tokenHash: sha256(token),
        csrfToken: randomBytes(32).toString("base64url"),
        subject: identity.subject,
        issuer: identity.issuer,
        displayName: identity.displayName,
        ...(identity.name === undefined ? {} : { name: identity.name }),
        idToken: identity.idToken,
        ...(identity.refreshToken && opts.tokenKey
          ? { refreshTokenEnc: sealToken(opts.tokenKey, identity.refreshToken, id) }
          : {}),
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS).toISOString(),
        lastSeenAt: now.toISOString(),
        endedAt: null,
      };
      await store.put("session", session);
      return { token, session };
    },

    async resolve(token) {
      if (!token || token.length > 128) return null;
      const { items } = await store.query<SessionRecord>(
        "session",
        { where: { tokenHash: sha256(token) } },
        { limit: 1 },
      );
      const s = items[0];
      if (!s || s.endedAt !== null) return null;
      const now = clock().getTime();
      if (now >= Date.parse(s.expiresAt)) return null;
      const lastSeen = Date.parse(s.lastSeenAt);
      if (now - lastSeen >= SESSION_IDLE_MS) return null;
      if (now - lastSeen >= TOUCH_INTERVAL_MS) {
        const lastSeenAt = new Date(now).toISOString();
        // A lost race means another request touched it just now; either way the session is live.
        if (await update(s, { lastSeenAt })) return { ...s, version: s.version + 1, lastSeenAt };
      }
      return s;
    },

    async end(session) {
      let s: SessionRecord | null = session;
      for (let i = 0; i < 5 && s && s.endedAt === null; i++) {
        const at = clock().toISOString();
        // Sign-out deletes the stored refresh token (spec 180 D7).
        if (await update(s, { endedAt: at, expiresAt: at }, true)) return;
        s = await store.get<SessionRecord>("session", s.id);
      }
    },

    setCookie(c, token) {
      setCookie(c, SESSION_COOKIE, token, {
        httpOnly: true,
        secure,
        sameSite: "Lax",
        path: "/",
        maxAge: SESSION_LIFETIME_MS / 1000,
      });
    },

    clearCookie(c) {
      deleteCookie(c, SESSION_COOKIE, { path: "/", secure, httpOnly: true, sameSite: "Lax" });
    },

    readCookie: (c) => getCookie(c, SESSION_COOKIE),
  };
};

/**
 * Resolves the request's session once and memoises it on the context. Generic over the Hono
 * environment so the composition root's own AppEnv (a superset of ApiEnv) can call it.
 */
export const lookupSession = <E extends ApiEnv>(c: Context<E>): Promise<SessionRecord | null> => {
  const ctx = c as unknown as Context<ApiEnv>;
  let pending = ctx.get("sessionLookup") as Promise<SessionRecord | null> | undefined;
  if (!pending) {
    const { sessions } = ctx.get("services");
    pending = sessions.resolve(sessions.readCookie(ctx));
    ctx.set("sessionLookup", pending);
  }
  return pending;
};

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** 401 unless the request carries a live operator session; audits the refusal. */
export const requireSession: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const session = await lookupSession(c);
  if (!session) {
    await c.get("services").audit.record({
      kind: "change",
      actor: { kind: "anonymous" },
      surface: "ui",
      tool: `${c.req.method} ${c.req.path}`,
      outcome: "refused",
      reason: "no operator session",
    });
    return sendError(c, "unauthenticated");
  }
  c.set("session", session);
  await next();
};

/**
 * CSRF check for state-changing requests. Needs requireSession first.
 * Requires an Origin equal to IP_PUBLIC_URL's origin and the session's CSRF token, read from
 * the x-csrf-token header or, for HTML form posts, the `csrf` form field.
 */
export const requireCsrf =
  (opts: { formField?: boolean } = {}): MiddlewareHandler<ApiEnv> =>
  async (c, next) => {
    if (!UNSAFE.has(c.req.method)) return next();
    const { config, audit } = c.get("services");
    const session = c.get("session");
    const expectedOrigin = new URL(config.publicUrl).origin;
    let presented = c.req.header("x-csrf-token");
    if (presented === undefined && opts.formField) {
      const type = c.req.header("content-type") ?? "";
      if (/^(application\/x-www-form-urlencoded|multipart\/form-data)/i.test(type)) {
        const form = await c.req.parseBody();
        presented = typeof form.csrf === "string" ? form.csrf : undefined;
      }
    }
    let reason: string | null = null;
    if (c.req.header("origin") !== expectedOrigin) reason = "Origin missing or not same-origin";
    else if (presented === undefined) reason = "CSRF token missing";
    else if (!safeEqual(presented, session.csrfToken)) reason = "CSRF token does not match";
    if (reason !== null) {
      await audit.record({
        kind: "change",
        actor: operatorActor(session),
        surface: "ui",
        tool: `${c.req.method} ${c.req.path}`,
        outcome: "refused",
        reason,
      });
      return sendError(c, "csrf-failed");
    }
    await next();
  };
