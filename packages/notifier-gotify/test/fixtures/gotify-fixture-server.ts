// A fixture Gotify server, written from the documented message API (research R1): POST /message
// with the application token in `X-Gotify-Key`, JSON `{ title, message, priority, extras }`, answer
// 200 with the stored message. See specs/059-alerts-and-detectors/deviations.md for the assumptions
// to verify against a live Gotify. Invented data only. Listens on 127.0.0.1, ephemeral port.
import { createServer, type Server } from "node:http";

export const FIXTURE_TOKEN = "fixture-gotify-token-do-not-leak";
/** A token the fixture answers 400 to, to exercise the Invalid mapping. */
export const REJECTED_TOKEN = "fixture-gotify-rejected-token";

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly key: string | null;
  readonly contentType: string | null;
  readonly body: Record<string, unknown> | null;
}

export interface GotifyFixture {
  readonly url: string;
  readonly requests: readonly RecordedRequest[];
  /** The next requests answer this status (without checking the token). `null` clears it. */
  failWith(status: number | null): void;
  /** The server holds each request this long before answering. */
  setDelay(ms: number): void;
  close(): Promise<void>;
}

export const startGotifyFixture = async (): Promise<GotifyFixture> => {
  const requests: RecordedRequest[] = [];
  let forced: number | null = null;
  let delayMs = 0;
  let nextId = 1;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      let body: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        body =
          typeof parsed === "object" && parsed !== null
            ? (parsed as Record<string, unknown>)
            : null;
      } catch {
        body = null;
      }
      const key = req.headers["x-gotify-key"];
      const rec: RecordedRequest = {
        method: req.method ?? "",
        path: req.url ?? "",
        key: typeof key === "string" ? key : null,
        contentType: req.headers["content-type"] ?? null,
        body,
      };
      requests.push(rec);
      const answer = () => {
        const send = (status: number, payload: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        if (forced !== null) return send(forced, { error: "forced" });
        if (rec.method !== "POST" || rec.path !== "/message")
          return send(404, { error: "no route" });
        if (rec.key === REJECTED_TOKEN) {
          return send(400, { error: "Bad Request", errorDescription: "title is required" });
        }
        if (rec.key !== FIXTURE_TOKEN) {
          return send(401, { error: "Unauthorized", errorCode: 401 });
        }
        if (!body || typeof body.message !== "string") {
          return send(400, { error: "Bad Request", errorDescription: "message is required" });
        }
        return send(200, {
          id: nextId++,
          appid: 1,
          message: body.message,
          title: body.title,
          priority: body.priority,
          date: "2026-12-11T10:00:00Z",
        });
      };
      if (delayMs > 0) setTimeout(answer, delayMs);
      else answer();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    failWith(status) {
      forced = status;
    },
    setDelay(ms) {
      delayMs = ms;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
