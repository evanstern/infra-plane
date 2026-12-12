// A fixture `bw serve` API (spec 057 R1). Shapes are recalled from the Bitwarden CLI docs and
// recorded as assumptions in specs/057-secret-inventory/deviations.md. Every secret-looking string
// is an invented placeholder; the adapter must never let any of them out. Listens on 127.0.0.1.
import { createServer, type Server } from "node:http";

export const FIXTURE_TOKEN = "fixture-bw-token-not-a-secret";

/** Every string below must never appear in any adapter output. */
export const FIXTURE_SECRET_STRINGS = [
  "fixture-not-a-secret-pw-1",
  "fixture-not-a-secret-pw-2",
  "fixture-not-a-secret-notes-1",
  "fixture-not-a-secret-field-1",
  "fixture-not-a-secret-totp-1",
  "fixture-not-a-secret-user-1",
  "https://login.example.internal/fixture-uri-1",
];

export const FOLDERS = [
  { object: "folder", id: "folder-1", name: "shop" },
  { object: "folder", id: "folder-2", name: "shared" },
];

export const ITEMS = [
  {
    object: "item",
    id: "item-1",
    name: "db-password",
    folderId: "folder-1",
    type: 1,
    creationDate: "2026-01-01T00:00:00.000Z",
    revisionDate: "2026-06-01T00:00:00.000Z",
    notes: "fixture-not-a-secret-notes-1",
    login: {
      username: "fixture-not-a-secret-user-1",
      password: "fixture-not-a-secret-pw-1",
      totp: "fixture-not-a-secret-totp-1",
      uris: [{ match: null, uri: "https://login.example.internal/fixture-uri-1" }],
    },
    fields: [{ name: "pin", value: "fixture-not-a-secret-field-1", type: 1 }],
  },
  {
    object: "item",
    id: "item-2",
    name: "api-token",
    folderId: null,
    type: 1,
    creationDate: "2026-02-01T00:00:00.000Z",
    revisionDate: "2026-02-02T00:00:00.000Z",
    notes: null,
    login: { username: null, password: "fixture-not-a-secret-pw-2", totp: null, uris: [] },
    fields: [],
  },
  {
    // A folder id the folder list does not hold, and a missing revision date.
    object: "item",
    id: "item-3",
    name: "orphan-folder-item",
    folderId: "folder-gone",
    type: 2,
    notes: "fixture-not-a-secret-notes-1",
  },
  { object: "item", id: "item-4", folderId: "folder-2", login: {} },
];

export interface BwFixture {
  readonly url: string;
  readonly requests: string[];
  /** Makes the next listing answer with this raw body and status instead. */
  respondWith(status: number, body: string): void;
  close(): Promise<void>;
}

export const startBwFixture = async (opts: { token?: string } = {}): Promise<BwFixture> => {
  const requests: string[] = [];
  let override: { status: number; body: string } | null = null;
  const server: Server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (opts.token && req.headers.authorization !== `Bearer ${opts.token}`) {
      res.writeHead(401).end();
      return;
    }
    if (override) {
      res.writeHead(override.status, { "content-type": "application/json" }).end(override.body);
      return;
    }
    const send = (data: unknown[]) =>
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ success: true, data: { object: "list", data } }));
    if (req.method === "GET" && req.url === "/list/object/items") return send(ITEMS);
    if (req.method === "GET" && req.url === "/list/object/folders") return send(FOLDERS);
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    respondWith: (status, body) => {
      override = { status, body };
    },
    close: () => new Promise((r) => server.close(() => r())),
  };
};
