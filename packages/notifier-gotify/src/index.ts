// Gotify notifier (ADR-0029, spec 059 R1): pushes a neutral notification with POST /message.
// The application token travels only in `X-Gotify-Key`. Gotify has no action buttons, so the
// push carries one markdown link and the click URL instead. Every failure leaves as a PortError;
// the token never appears in a message. Field names are recorded in
// specs/059-alerts-and-detectors/deviations.md as assumptions to verify against a live Gotify.
import {
  type Notification,
  type NotifierCapabilities,
  type NotifierPort,
  PortError,
} from "@infra-plane/core";

export interface GotifyOptions {
  /** The notifier name from configuration. */
  readonly name: string;
  /** Origin (and optional path prefix) of Gotify, for example "https://gotify.example.internal". */
  readonly baseUrl: string;
  /** The application token (an environment variable's value, never committed). */
  readonly token: string;
}

const ROUTE = "/message";

const PRIORITY: Record<Notification["severity"], number> = { critical: 8, warning: 5, info: 2 };
/** A resolved push is informational whatever the group's severity was. */
const RESOLVED_PRIORITY = 2;

const CAPS: NotifierCapabilities = { actions: false, priority: true, markdown: true };

export const createGotifyNotifier = (opts: GotifyOptions): NotifierPort => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");

  return {
    name: opts.name,
    kind: "gotify",
    capabilities: () => ({ ...CAPS }),
    async send(n, deadline) {
      const remaining = deadline.getTime() - Date.now();
      if (remaining <= 0) throw new PortError("Unreachable", `${opts.name} send past its deadline`);
      const payload = {
        title: n.resolved ? `Resolved: ${n.title}` : n.title,
        message: `${n.body}\n\n[Open in infra-plane](${n.url})`,
        priority: n.resolved ? RESOLVED_PRIORITY : PRIORITY[n.severity],
        extras: {
          "client::display": { contentType: "text/markdown" },
          "client::notification": { click: { url: n.url } },
        },
      };
      let res: Response;
      try {
        res = await fetch(new URL(`${prefix}${ROUTE}`, base.origin), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-Gotify-Key": opts.token,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(remaining),
        });
      } catch (err) {
        const timedOut =
          err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        throw new PortError(
          "Unreachable",
          `${opts.name} unreachable: ${timedOut ? "timed out" : "connection failed"}`,
        );
      }
      if (res.status === 401 || res.status === 403) {
        throw new PortError("Forbidden", `${opts.name} refused the credential`);
      }
      if (res.status >= 500)
        throw new PortError("Unreachable", `${opts.name} answered ${res.status}`);
      if (res.status < 200 || res.status >= 300) {
        throw new PortError("Invalid", `${opts.name} answered ${res.status} for the message`);
      }
      let id: unknown = null;
      try {
        const body: unknown = await res.json();
        id = typeof body === "object" && body !== null ? (body as { id?: unknown }).id : null;
      } catch {
        // An accepted push with an unreadable answer is still sent; there is just no id.
      }
      return { providerId: typeof id === "number" || typeof id === "string" ? String(id) : null };
    },
  };
};
