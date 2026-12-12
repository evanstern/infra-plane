// A fixture Synology DSM web API, written from research R2 and recalled field names; see
// specs/060-storage-health/deviations.md for every assumption. No real appliance data: names, ids
// and the credentials are invented. Listens on 127.0.0.1 on an ephemeral port.
import { createServer, type IncomingMessage, type Server } from "node:http";

export const FIXTURE_USER = "fixture-reader";
export const FIXTURE_PASSWORD = "fixture-dsm-password-do-not-leak";
const GB = 1_000_000_000;

export interface FxVolume {
  id: string;
  display_name: string;
  vol_path: string;
  status: string;
  total: number;
  used: number;
}
export interface FxShare {
  name: string;
  vol_path: string;
  /** MB; 0 = no quota. */
  quota_value: number;
  /** MB. */
  share_quota_used: number;
}

export const seedVolumes = (): FxVolume[] => [
  {
    id: "volume_1",
    display_name: "Volume 1",
    vol_path: "/volume1",
    status: "normal",
    total: 100 * GB,
    used: 40 * GB,
  },
  {
    id: "volume_2",
    display_name: "Volume 2",
    vol_path: "/volume2",
    status: "degraded",
    total: 50 * GB,
    used: 10 * GB,
  },
  {
    id: "volume_3",
    display_name: "Volume 3",
    vol_path: "/volume3",
    status: "something-new",
    total: 10 * GB,
    used: 1 * GB,
  },
];

export const seedShares = (): FxShare[] => [
  { name: "media", vol_path: "/volume1", quota_value: 30_000, share_quota_used: 20_000 },
  { name: "scratch", vol_path: "/volume2", quota_value: 0, share_quota_used: 1_000 },
  { name: "elsewhere", vol_path: "/volume9", quota_value: 0, share_quota_used: 5 },
];

/** A share as File Station lists it (SYNO.FileStation.List list_share, spec 074). */
export interface FxFsShare {
  name: string;
  real_path: string;
  totalspace: number;
  freespace: number;
}

/** The shares an account outside the administrators group may read, and its own home. */
export const seedFsShares = (): FxFsShare[] => [
  { name: "media", real_path: "/volume1/media", totalspace: 100 * GB, freespace: 60 * GB },
  { name: "scratch", real_path: "/volume2/scratch", totalspace: 50 * GB, freespace: 40 * GB },
  { name: "usb-backup", real_path: "/usbshare1/usb-backup", totalspace: 2 * GB, freespace: 1 * GB },
  {
    name: "home",
    real_path: `/volume1/homes/${FIXTURE_USER}`,
    totalspace: 100 * GB,
    freespace: 60 * GB,
  },
];

export interface DsmFixtureOptions {
  readonly volumes?: FxVolume[];
  readonly shares?: FxShare[];
  /**
   * "admin" (the default) serves every call. "non-admin" answers DSM 105 to the storage and share
   * lists, as an account outside the administrators group gets, and serves File Station only.
   */
  readonly mode?: "admin" | "non-admin";
  readonly fsShares?: FxFsShare[];
}

export interface DsmFixture {
  readonly url: string;
  /** `api.method` of every call that reached the API, in order. */
  readonly calls: string[];
  /** The form parameters of every login and every logout call, in order. */
  readonly logins: Record<string, string>[];
  readonly logouts: Record<string, string>[];
  /** HTTP methods used, in order. */
  readonly httpMethods: string[];
  /** Every request URL (path and query), to prove no credential is put in one. */
  readonly urls: string[];
  /** The next data call answers DSM error 119 (the session is gone), once. */
  expireSessionOnce(): void;
  /** Every call to this API answers DSM 105 from now on; null clears it. */
  denyApi(api: string | null): void;
  /** Every data call answers this DSM error code. */
  failWith(code: number | null): void;
  /** Every call answers this HTTP status. */
  respondWith(status: number | null): void;
  /** Every body is not JSON. */
  garbage(on: boolean): void;
  close(): Promise<void>;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });

export const startDsmFixture = (opts: DsmFixtureOptions = {}): Promise<DsmFixture> =>
  new Promise((resolve, reject) => {
    const volumes = opts.volumes ?? seedVolumes();
    const shares = opts.shares ?? seedShares();
    const fsShares = opts.fsShares ?? seedFsShares();
    const nonAdmin = opts.mode === "non-admin";
    const calls: string[] = [];
    const httpMethods: string[] = [];
    const urls: string[] = [];
    const logins: Record<string, string>[] = [];
    const logouts: Record<string, string>[] = [];
    let denied: string | null = null;
    const sessions = new Set<string>();
    let serial = 0;
    let expireOnce = false;
    let failCode: number | null = null;
    let httpStatus: number | null = null;
    let junk = false;

    const server: Server = createServer((req, res) => {
      void (async () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        urls.push(`${url.pathname}${url.search}`);
        httpMethods.push(req.method ?? "GET");
        if (httpStatus !== null) return void res.writeHead(httpStatus).end("x");
        if (junk) return void res.writeHead(200, { "content-type": "text/html" }).end("<html>");
        if (url.pathname !== "/webapi/entry.cgi") return void res.writeHead(404).end("no\n");
        const form = new URLSearchParams(req.method === "POST" ? await readBody(req) : "");
        const get = (k: string): string | null => url.searchParams.get(k) ?? form.get(k);
        const api = get("api") ?? "";
        const method = get("method") ?? "";
        calls.push(`${api}.${method}`);
        const json = (body: unknown) =>
          void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
        const fail = (code: number) => json({ success: false, error: { code } });

        if (api === "SYNO.API.Auth" && method === "login") {
          logins.push(Object.fromEntries(form));
          // DSM refuses a named session to an account outside the administrators group.
          if (get("session") !== null) return fail(402);
          if (get("account") !== FIXTURE_USER || get("passwd") !== FIXTURE_PASSWORD)
            return fail(400);
          const sid = `sid-${++serial}`;
          sessions.add(sid);
          return json({ success: true, data: { sid } });
        }
        if (api === "SYNO.API.Auth" && method === "logout") {
          logouts.push(Object.fromEntries(form));
          sessions.delete(get("_sid") ?? "");
          return json({ success: true });
        }
        if (failCode !== null) return fail(failCode);
        if (expireOnce) {
          expireOnce = false;
          sessions.clear();
          return fail(119);
        }
        if (!sessions.has(get("_sid") ?? "")) return fail(119);
        if (api === "SYNO.FileStation.List" && method === "list_share") {
          return json({
            success: true,
            data: {
              total: fsShares.length,
              offset: 0,
              shares: fsShares.map((s) => ({
                isdir: true,
                name: s.name,
                path: `/${s.name}`,
                additional: {
                  real_path: s.real_path,
                  volume_status: {
                    freespace: s.freespace,
                    readonly: false,
                    totalspace: s.totalspace,
                  },
                },
              })),
            },
          });
        }
        if (nonAdmin && (api === "SYNO.Storage.CGI.Storage" || api === "SYNO.Core.Share"))
          return fail(105);
        if (denied !== null && api === denied) return fail(105);
        if (api === "SYNO.Storage.CGI.Storage" && method === "load_info") {
          return json({
            success: true,
            data: {
              volumes: volumes.map((v) => ({
                id: v.id,
                display_name: v.display_name,
                vol_path: v.vol_path,
                status: v.status,
                size: { total: String(v.total), used: String(v.used) },
              })),
            },
          });
        }
        if (api === "SYNO.Core.Share" && method === "list") {
          return json({
            success: true,
            data: {
              total: shares.length,
              shares: shares.map((s) => ({
                name: s.name,
                vol_path: s.vol_path,
                quota_value: s.quota_value,
                share_quota_used: s.share_quota_used,
              })),
            },
          });
        }
        fail(102);
      })();
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        calls,
        httpMethods,
        urls,
        logins,
        logouts,
        denyApi: (a) => {
          denied = a;
        },
        expireSessionOnce: () => {
          expireOnce = true;
        },
        failWith: (c) => {
          failCode = c;
        },
        respondWith: (s) => {
          httpStatus = s;
        },
        garbage: (on) => {
          junk = on;
        },
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
