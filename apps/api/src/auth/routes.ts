// OIDC sign-in, callback and sign-out (T030, ADR-0013).
import { isPortError } from "@infra-plane/core";
import { Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import type { ApiEnv } from "../env.js";
import { cookieIsSecure, operatorActor, requireCsrf, requireSession } from "./session.js";

export const SIGNIN_COOKIE = "ip_signin";
const SIGNIN_TTL_MS = 10 * 60 * 1000;

/** Only same-origin relative paths: "/x" yes; "//host", "/\host", "http:..." and control chars no. */
export const safeReturnTo = (value: string | undefined | null): string => {
  if (!value?.startsWith("/")) return "/";
  if (value.startsWith("//") || value.startsWith("/\\")) return "/";
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return "/";
  return value;
};

const page = (title: string, body: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
  `<body><main><h1>${title}</h1><p>${body}</p><p><a href="/">Back to infra-plane</a></p></main></body></html>`;

interface SignInCookie {
  readonly saved: string;
  readonly returnTo: string;
  readonly issuedAt: number;
}

const parseSignIn = (raw: string | false | undefined, now: number): SignInCookie | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SignInCookie>;
    if (
      typeof v.saved === "string" &&
      typeof v.returnTo === "string" &&
      typeof v.issuedAt === "number" &&
      now - v.issuedAt >= 0 &&
      now - v.issuedAt < SIGNIN_TTL_MS
    ) {
      return { saved: v.saved, returnTo: v.returnTo, issuedAt: v.issuedAt };
    }
  } catch {
    // fall through
  }
  return null;
};

export const authRoutes = (): Hono<ApiEnv> => {
  const auth = new Hono<ApiEnv>();

  auth.get("/sign-in", async (c) => {
    const { identity, config, clock } = c.get("services");
    const returnTo = safeReturnTo(c.req.query("returnTo"));
    const { redirectUrl, saved } = await identity.beginSignIn(returnTo);
    const value: SignInCookie = { saved, returnTo, issuedAt: clock().getTime() };
    await setSignedCookie(c, SIGNIN_COOKIE, JSON.stringify(value), config.sessionSecret, {
      httpOnly: true,
      secure: cookieIsSecure(config.publicUrl),
      sameSite: "Lax",
      path: "/auth",
      maxAge: SIGNIN_TTL_MS / 1000,
    });
    return c.redirect(redirectUrl, 302);
  });

  auth.get("/callback", async (c) => {
    const { identity, config, clock, audit, sessions, authz } = c.get("services");
    const secure = cookieIsSecure(config.publicUrl);
    const raw = await getSignedCookie(c, config.sessionSecret, SIGNIN_COOKIE);
    deleteCookie(c, SIGNIN_COOKIE, { path: "/auth", secure, httpOnly: true, sameSite: "Lax" });
    const pending = parseSignIn(raw, clock().getTime());
    const refuse = async (status: 400 | 403, reason: string, message: string) => {
      await audit.record({
        kind: "change",
        actor: { kind: "anonymous" },
        surface: "ui",
        tool: "sign_in",
        outcome: "refused",
        reason,
      });
      return c.html(page("Sign-in refused", message), status);
    };
    if (!pending) {
      return refuse(400, "sign-in state missing, invalid or expired", "Start the sign-in again.");
    }

    // The provider redirected to IP_PUBLIC_URL/auth/callback; rebuild that URL rather than trust
    // the Host this process saw (it may sit behind a reverse proxy).
    const callbackUrl = new URL(`${config.publicUrl}/auth/callback`);
    callbackUrl.search = new URL(c.req.url).search;
    let who: Awaited<ReturnType<typeof identity.completeSignIn>>;
    try {
      who = await identity.completeSignIn(callbackUrl, pending.saved);
    } catch (err) {
      if (isPortError(err, "Forbidden")) {
        return refuse(403, err.message, "The identity provider's answer was not accepted.");
      }
      await audit.record({
        kind: "change",
        actor: { kind: "anonymous" },
        surface: "ui",
        tool: "sign_in",
        outcome: "failed",
        reason: isPortError(err) ? err.message : "sign-in failed",
      });
      return c.html(page("Sign-in failed", "The identity provider could not be reached."), 502);
    }

    // A person is admitted by the operator settings as before, or by any role binding (spec 113 D10).
    if (!identity.isOperator(who) && !(await authz?.admits(who))) {
      return refuse(
        403,
        `subject "${who.subject}" is not an operator`,
        "Your account is not an infra-plane operator.",
      );
    }
    await authz?.rememberPerson(who);

    const { token, session } = await sessions.create(who);
    sessions.setCookie(c, token);
    await audit.record({
      kind: "change",
      actor: operatorActor(session),
      surface: "ui",
      tool: "sign_in",
      outcome: "allowed",
    });
    return c.redirect(safeReturnTo(pending.returnTo), 302);
  });

  auth.post("/sign-out", requireSession, requireCsrf({ formField: true }), async (c) => {
    const { identity, audit, sessions } = c.get("services");
    const session = c.get("session");
    await sessions.end(session);
    sessions.clearCookie(c);
    await audit.record({
      kind: "change",
      actor: operatorActor(session),
      surface: "ui",
      tool: "sign_out",
      outcome: "succeeded",
    });
    let target = "/";
    try {
      target = (await identity.signOutUrl(session.idToken)) ?? "/";
    } catch {
      // The local session is already gone; the provider's end-session step is best effort.
    }
    return c.redirect(target, 303);
  });

  return auth;
};
