// Synology storage adapter (ADR-0032, spec 060 R2, spec 074): reads volumes and shares from the
// DSM web API with a read-only account. Read-only: the only calls are login, SYNO.Storage.CGI.Storage
// load_info, SYNO.Core.Share list, SYNO.FileStation.List list_share and logout. An account outside
// the administrators group gets DSM 105 on the first two; the adapter then reads File Station
// instead (spec 074 D2): volumes are derived from the shares, and quotas and share use are not
// known. Every failure leaves as a PortError; neither the password nor the session id appears in a
// message or a request URL. Field names are recorded in specs/060-storage-health/deviations.md as
// assumptions to verify against a live DSM.
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  PortError,
  type ShareProtocol,
  type StorageAccessMode,
  type StorageCapabilities,
  type StoragePort,
  type StorageShare,
  type StorageVolume,
  type VolumeStatus,
} from "@infra-plane/core";

export interface SynologyStorageOptions {
  /** The instance name from configuration; no `/`. */
  readonly instance: string;
  /** Origin of DSM, for example "https://nas.example.internal:5001". */
  readonly baseUrl: string;
  /** A read-only DSM account; it need not be an administrator (spec 074). */
  readonly username: string;
  readonly password: string;
  /** PEM bundle that signed the server certificate (as the hypervisor adapter takes it). */
  readonly ca?: string;
  readonly insecureTls?: boolean;
  /** Reported on every share; DSM's share list does not say. Default `["other"]`. */
  readonly protocols?: readonly ShareProtocol[];
  /**
   * How long one DSM session is kept before the adapter signs in again (spec 082 D1). A session
   * keeps the rights the account had when it signed in, so a permission granted later is seen only
   * after a new sign-in. Default five minutes; a re-scan signs in again at once.
   */
  readonly sessionMaxAgeMs?: number;
}

export interface SynologyStorage extends StoragePort {
  /** Logs the session out, when there is one. */
  dispose(): Promise<void>;
}

const MB = 1_048_576;
const ENTRY = "/webapi/entry.cgi";
const NO_RIGHT = Symbol("DSM 105");

interface DsmReply {
  readonly success: boolean;
  readonly data?: unknown;
  readonly code?: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
};

const statusOf = (v: unknown): VolumeStatus =>
  v === "normal" || v === "degraded" || v === "crashed" ? v : "unknown";

export const createSynologyStorage = (opts: SynologyStorageOptions): SynologyStorage => {
  if (opts.instance === "" || opts.instance.includes("/"))
    throw new PortError("Invalid", "a storage instance name is not empty and has no slash");
  const base = new URL(opts.baseUrl);
  const secure = base.protocol === "https:";
  const prefix = base.pathname.replace(/\/+$/, "");
  /** "admin" until DSM answers 105 to an admin call; a new login starts over (spec 074 D2). */
  let mode: "admin" | "fs" = "admin";
  const protocols: readonly ShareProtocol[] = opts.protocols ?? ["other"];
  let sid: string | null = null;
  let sidAt = 0;
  const sessionMaxAgeMs = opts.sessionMaxAgeMs ?? 300_000;
  /** The mode of the last good read; null before the first one. */
  let lastMode: StorageAccessMode | null = null;

  const timeoutLeft = (deadline: Date): number => {
    const left = deadline.getTime() - Date.now();
    if (left <= 0) throw new PortError("Unreachable", `${opts.instance} read past its deadline`);
    return left;
  };

  /** One POST to entry.cgi; the form body carries every parameter, so none is in the URL. */
  const call = (params: Record<string, string>, timeoutMs: number): Promise<DsmReply> =>
    new Promise((resolve, reject) => {
      const body = new URLSearchParams(params).toString();
      const common = {
        method: "POST",
        hostname: base.hostname,
        port: base.port === "" ? (secure ? 443 : 80) : Number(base.port),
        path: `${prefix}${ENTRY}`,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": String(Buffer.byteLength(body)),
        },
      };
      const req = secure
        ? httpsRequest({
            ...common,
            ...(opts.ca !== undefined ? { ca: opts.ca } : {}),
            rejectUnauthorized: opts.insecureTls !== true,
          })
        : httpRequest(common);
      const fail = (e: PortError) => reject(e);
      const timer = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
      req.on("response", (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("error", () => {
          clearTimeout(timer);
          fail(new PortError("Unreachable", `${opts.instance} connection failed`));
        });
        res.on("end", () => {
          clearTimeout(timer);
          const status = res.statusCode ?? 0;
          if (status >= 500)
            return fail(new PortError("Unreachable", `${opts.instance} answered ${status}`));
          if (status < 200 || status >= 300)
            return fail(
              new PortError("Invalid", `${opts.instance} answered ${status} for the web API`),
            );
          let parsed: unknown;
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            return fail(
              new PortError("Invalid", `${opts.instance} returned an unreadable response`),
            );
          }
          if (!isRecord(parsed) || typeof parsed.success !== "boolean")
            return fail(
              new PortError("Invalid", `${opts.instance} returned an unexpected response shape`),
            );
          const code =
            isRecord(parsed.error) && typeof parsed.error.code === "number"
              ? parsed.error.code
              : undefined;
          resolve({
            success: parsed.success,
            ...(parsed.data !== undefined ? { data: parsed.data } : {}),
            ...(code !== undefined ? { code } : {}),
          });
        });
      });
      req.on("error", () => {
        clearTimeout(timer);
        fail(new PortError("Unreachable", `${opts.instance} unreachable`));
      });
      req.end(body);
    });

  const login = async (deadline: Date): Promise<string> => {
    const reply = await call(
      {
        api: "SYNO.API.Auth",
        version: "6",
        method: "login",
        account: opts.username,
        passwd: opts.password,
        format: "sid",
      },
      timeoutLeft(deadline),
    );
    if (!reply.success) {
      const c = reply.code ?? 0;
      if (c >= 400 && c <= 410)
        throw new PortError("Forbidden", `${opts.instance} refused the credential (DSM ${c})`);
      throw new PortError("Invalid", `${opts.instance} refused the login (DSM ${c})`);
    }
    const got = isRecord(reply.data) ? reply.data.sid : undefined;
    if (typeof got !== "string" || got === "")
      throw new PortError("Invalid", `${opts.instance} returned no session`);
    sid = got;
    sidAt = Date.now();
    mode = "admin";
    return got;
  };

  /** Signs the session out (best effort) and forgets it. */
  const dropSession = async (): Promise<void> => {
    const id = sid;
    sid = null;
    if (id === null) return;
    try {
      await call({ api: "SYNO.API.Auth", version: "6", method: "logout", _sid: id }, 3000);
    } catch {
      // A logout that fails leaves a session that DSM expires on its own.
    }
  };

  /** A data call with the session; on DSM 119 (session gone) logs in again once and retries. */
  const data = async (
    params: Record<string, string>,
    deadline: Date,
    /** Return `NO_RIGHT` on DSM 105 instead of throwing, so the caller can change mode. */
    soft = false,
  ): Promise<unknown> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (sid !== null && Date.now() - sidAt >= sessionMaxAgeMs) await dropSession();
      const id = sid ?? (await login(deadline));
      const reply = await call({ ...params, _sid: id }, timeoutLeft(deadline));
      if (reply.success) return reply.data;
      const c = reply.code ?? 0;
      if (c === 119 || c === 106) {
        sid = null;
        if (attempt === 0) continue;
        throw new PortError("Forbidden", `${opts.instance} would not keep a session (DSM ${c})`);
      }
      if (c === 105 && soft) return NO_RIGHT;
      if (c === 105 || (c >= 400 && c <= 410))
        throw new PortError("Forbidden", `${opts.instance} refused the request (DSM ${c})`);
      throw new PortError("Invalid", `${opts.instance} returned an error (DSM ${c})`);
    }
    throw new PortError("Forbidden", `${opts.instance} would not keep a session`);
  };

  interface RawVolume {
    readonly volume: StorageVolume;
    readonly path: string | null;
  }

  /** The admin volume list, or `NO_RIGHT` when DSM answers 105 (the account is no administrator). */
  const readVolumes = async (deadline: Date): Promise<RawVolume[] | typeof NO_RIGHT> => {
    const d = await data(
      { api: "SYNO.Storage.CGI.Storage", version: "1", method: "load_info" },
      deadline,
      true,
    );
    if (d === NO_RIGHT) return NO_RIGHT;
    const list = isRecord(d) ? d.volumes : undefined;
    if (!Array.isArray(list))
      throw new PortError("Invalid", `${opts.instance} returned an unexpected volume list`);
    const at = new Date();
    const out: RawVolume[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      if (!isRecord(raw) || typeof raw.id !== "string" || raw.id === "" || seen.has(raw.id))
        continue;
      seen.add(raw.id);
      const size = isRecord(raw.size) ? raw.size : {};
      out.push({
        path: typeof raw.vol_path === "string" ? raw.vol_path : null,
        volume: {
          id: raw.id,
          name:
            typeof raw.display_name === "string" && raw.display_name !== ""
              ? raw.display_name
              : raw.id,
          status: statusOf(raw.status),
          totalBytes: num(size.total),
          usedBytes: num(size.used),
          at,
        },
      });
    }
    return out;
  };

  /**
   * File Station mode (spec 074 D4, D5, D7): one list of the shares the account may read. Volumes
   * come from the `real_path` of each share; a share is kept at `/volume<n>/<name>` (this drops the
   * account's home) or at `/<mount>/<name>` (a USB disk, with no volume).
   */
  const readFileStation = async (
    deadline: Date,
  ): Promise<{ volumes: StorageVolume[]; shares: StorageShare[] }> => {
    const d = await data(
      {
        api: "SYNO.FileStation.List",
        version: "2",
        method: "list_share",
        additional: JSON.stringify(["volume_status", "real_path"]),
      },
      deadline,
    );
    const list = isRecord(d) ? d.shares : undefined;
    if (!Array.isArray(list))
      throw new PortError("Invalid", `${opts.instance} returned an unexpected share list`);
    const at = new Date();
    const volumes = new Map<string, StorageVolume>();
    const shares: StorageShare[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      if (!isRecord(raw) || typeof raw.name !== "string" || raw.name === "") continue;
      const extra = isRecord(raw.additional) ? raw.additional : {};
      const real = typeof extra.real_path === "string" ? extra.real_path : "";
      const onVolume = /^\/volume(\d+)\//.exec(real);
      if (onVolume) {
        const id = `volume_${onVolume[1]}`;
        const prev = volumes.get(id);
        if (prev === undefined || prev.totalBytes === null) {
          const st = isRecord(extra.volume_status) ? extra.volume_status : {};
          const total = num(st.totalspace);
          const free = num(st.freespace);
          volumes.set(id, {
            id,
            name: `Volume ${onVolume[1]}`,
            status: "unknown",
            totalBytes: total,
            usedBytes: total === null || free === null ? null : Math.max(0, total - free),
            at,
          });
        }
      }
      const own = /^\/volume(\d+)\/[^/]+$/.exec(real);
      const mount = own ? null : /^\/[^/]+\/[^/]+$/.exec(real);
      if ((!own && !mount) || seen.has(raw.name)) continue;
      seen.add(raw.name);
      shares.push({
        name: raw.name,
        volumeId: own ? `volume_${own[1]}` : null,
        protocols: [...protocols],
        usedBytes: null,
        quotaBytes: null,
        at,
      });
    }
    if (shares.length === 0)
      throw new PortError("Forbidden", `${opts.instance} lets the account read no shared folder`);
    return { volumes: [...volumes.values()], shares };
  };

  /** The admin share list, or `NO_RIGHT` when DSM answers 105 to it or to the volume list. */
  const readAdminShares = async (deadline: Date): Promise<StorageShare[] | typeof NO_RIGHT> => {
    const volumes = await readVolumes(deadline);
    if (volumes === NO_RIGHT) return NO_RIGHT;
    const byPath = new Map(volumes.flatMap((v) => (v.path ? [[v.path, v.volume.id]] : [])));
    const d = await data(
      {
        api: "SYNO.Core.Share",
        version: "1",
        method: "list",
        additional: JSON.stringify(["vol_path", "share_quota", "quota_value"]),
      },
      deadline,
      true,
    );
    if (d === NO_RIGHT) return NO_RIGHT;
    const list = isRecord(d) ? d.shares : undefined;
    if (!Array.isArray(list))
      throw new PortError("Invalid", `${opts.instance} returned an unexpected share list`);
    const at = new Date();
    const out: StorageShare[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      if (!isRecord(raw) || typeof raw.name !== "string" || raw.name === "" || seen.has(raw.name))
        continue;
      seen.add(raw.name);
      const quotaMb = num(raw.quota_value);
      const usedMb = num(raw.share_quota_used);
      out.push({
        name: raw.name,
        volumeId: typeof raw.vol_path === "string" ? (byPath.get(raw.vol_path) ?? null) : null,
        protocols: [...protocols],
        usedBytes: usedMb === null ? null : Math.round(usedMb * MB),
        quotaBytes: quotaMb === null || quotaMb === 0 ? null : Math.round(quotaMb * MB),
        at,
      });
    }
    return out;
  };

  return {
    instance: opts.instance,
    kind: "synology",
    capabilities: (): StorageCapabilities => ({
      volumes: true,
      shares: true,
      quotas: mode === "admin",
    }),
    async listVolumes(deadline) {
      if (mode === "admin") {
        const volumes = await readVolumes(deadline);
        if (volumes !== NO_RIGHT) {
          lastMode = "admin";
          return volumes.map((v) => v.volume);
        }
        mode = "fs";
      }
      const read = await readFileStation(deadline);
      lastMode = "fileStation";
      return read.volumes;
    },
    async listShares(deadline) {
      if (mode === "admin") {
        const shares = await readAdminShares(deadline);
        if (shares !== NO_RIGHT) {
          lastMode = "admin";
          return shares;
        }
        mode = "fs";
      }
      const read = await readFileStation(deadline);
      lastMode = "fileStation";
      return read.shares;
    },
    accessMode: () => lastMode,
    account: () => opts.username,
    async refresh() {
      await dropSession();
      mode = "admin";
    },
    permissionFix: (name) =>
      `In DSM, open Control Panel, then Shared Folder, select "${name}", choose Edit, then ` +
      `Permissions. Set the local user ${opts.username} to Read only (never Read/Write) and save. ` +
      "Then press Re-scan here.",
    dispose: dropSession,
  };
};
