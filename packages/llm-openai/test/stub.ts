// A local stub gateway that replays recorded fixtures. The last user message picks the scenario.
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

export interface SeenRequest {
  readonly headers: IncomingMessage["headers"];
  readonly body: { model: string; stream: boolean; max_tokens: number };
}

export interface Stub {
  readonly baseUrl: string;
  readonly seen: SeenRequest[];
  close(): Promise<void>;
}

export const startStub = async (): Promise<Stub> => {
  const seen: SeenRequest[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      if (req.url !== "/v1/chat/completions" || req.method !== "POST") {
        res.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      seen.push({ headers: req.headers, body });
      const last: string = body.messages.at(-1).content;
      if (last === "ERROR") {
        res.writeHead(500, { "content-type": "application/json" });
        res.end('{"error":{"message":"synthetic failure"}}');
        return;
      }
      if (last === "STALL") {
        // Send headers, then never finish: the adapter's deadline must end the call.
        res.writeHead(200, {
          "content-type": body.stream ? "text/event-stream" : "application/json",
        });
        res.write(body.stream ? ": open\n\n" : "");
        return;
      }
      if (last === "MALFORMED") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end("data: {not json\n\ndata: [DONE]\n\n");
        return;
      }
      if (last.startsWith("SSE:")) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(last.slice(4).replaceAll("\\n", "\n"));
        return;
      }
      if (last.startsWith("JSON:")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(last.slice(5));
        return;
      }
      if (body.stream && (last === "LENGTH" || last === "NODONE")) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(fixture(last === "LENGTH" ? "length.sse" : "no-done.sse"));
        return;
      }
      if (!body.stream) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(last === "TRUNC" ? '{"choices":[]}' : fixture("normal.json"));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(fixture(last === "TRUNC" ? "truncated.sse" : "normal.sse"));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    seen,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
};
