// The console flow (spec 062, research R1, ADR-0034): a ticket login as the console-only user, a
// vncproxy with websocket=1, then the vncwebsocket upgrade with the auth cookie. Verified against
// fixture servers only; it must be tried against a live host before production use.
//
// Every ticket and password stays in this file's closures. What the caller gets is a handle whose
// stream has been through the RFB shim (rfb.ts), so the VNC password never reaches the browser.
import { type ConsoleHandle, type ConsoleStream, PortError, type VmRef } from "@infra-plane/core";
import WebSocket from "ws";
import { createRawPveClient, type PveConnectionOptions } from "./client.js";
import { createRfbStream, type RfbSocket } from "./rfb.js";
import { vmPath } from "./snapshots.js";

export interface ConsoleCredential {
  /** For example "console@pve": a user that holds only the console right on the VMs. */
  readonly user: string;
  readonly password: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;

interface TicketResponse {
  ticket?: unknown;
  CSRFPreventionToken?: unknown;
}
interface ProxyResponse {
  port?: unknown;
  ticket?: unknown;
}

const wrap = (ws: WebSocket): RfbSocket => ({
  send: (d) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(d, { binary: true });
  },
  close: () => {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
  },
  onData: (l) =>
    ws.on("message", (data) => {
      const bytes = Array.isArray(data)
        ? Buffer.concat(data)
        : data instanceof ArrayBuffer
          ? Buffer.from(data)
          : data;
      l(bytes);
    }),
  onClose: (l) => {
    ws.on("close", l);
    ws.on("error", l);
  },
});

/** Signs in, opens the proxy and returns a handle; throws PortError, never with a credential. */
export const openConsole = async (
  conn: PveConnectionOptions,
  cred: ConsoleCredential,
  ref: VmRef,
): Promise<ConsoleHandle> => {
  const timeoutMs = conn.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const login = createRawPveClient(conn, {}, [cred.password]);
  let auth: TicketResponse;
  try {
    auth = ((await login.post("/access/ticket", {
      username: cred.user,
      password: cred.password,
    })) ?? {}) as TicketResponse;
  } catch (err) {
    if (err instanceof PortError && err.code === "Forbidden") {
      throw new PortError("Forbidden", "console sign-in failed");
    }
    throw err;
  }
  if (typeof auth.ticket !== "string" || typeof auth.CSRFPreventionToken !== "string") {
    throw new PortError("Unreachable", "console sign-in returned an unreadable response");
  }
  const authTicket = auth.ticket;
  const cookie = `PVEAuthCookie=${encodeURIComponent(authTicket)}`;
  const session = createRawPveClient(
    conn,
    { Cookie: cookie, CSRFPreventionToken: auth.CSRFPreventionToken },
    [authTicket, auth.CSRFPreventionToken, cred.password],
  );
  const proxy = ((await session.post(`${vmPath(ref)}/vncproxy`, { websocket: 1 })) ??
    {}) as ProxyResponse;
  const port = Number(proxy.port);
  if (!Number.isInteger(port) || typeof proxy.ticket !== "string") {
    throw new PortError("Unreachable", "the console proxy returned an unreadable response");
  }
  const vncTicket = proxy.ticket;

  const base = new URL(conn.baseUrl);
  const wsOrigin = `${base.protocol === "https:" ? "wss" : "ws"}://${base.host}`;
  const prefix = `${base.pathname.replace(/\/+$/, "").replace(/\/api2\/json$/, "")}/api2/json`;
  const url = `${wsOrigin}${prefix}${vmPath(ref)}/vncwebsocket?port=${port}&vncticket=${encodeURIComponent(vncTicket)}`;

  let stream: ConsoleStream | null = null;
  let closed = false;
  return {
    async connect() {
      if (closed) throw new PortError("Conflict", "console session is closed");
      if (stream) throw new PortError("Conflict", "console session is already connected");
      const ws = new WebSocket(url, ["binary"], {
        headers: { Cookie: cookie },
        ...(conn.ca !== undefined ? { ca: conn.ca } : {}),
        rejectUnauthorized: conn.insecureTls !== true,
        handshakeTimeout: timeoutMs,
      });
      // The shim listens from the start: the hypervisor's greeting can arrive in the same read
      // as the upgrade, before this function resumes.
      const shim = createRfbStream(wrap(ws), vncTicket);
      try {
        await new Promise<void>((resolve, reject) => {
          ws.once("open", () => resolve());
          // Messages are fixed text: the URL carries the ticket and must not appear in an error.
          ws.once("unexpected-response", (_req, res) => {
            ws.terminate();
            reject(
              res.statusCode === 401 || res.statusCode === 403
                ? new PortError("Forbidden", "the console socket was refused")
                : new PortError("Unreachable", "the console socket could not be opened"),
            );
          });
          ws.once("error", () =>
            reject(new PortError("Unreachable", "the console socket could not be opened")),
          );
        });
      } catch (err) {
        shim.close();
        throw err;
      }
      stream = shim;
      return shim;
    },
    async close() {
      if (closed) return;
      closed = true;
      stream?.close();
    },
  };
};
