// Emby media-server adapter (ADR-0034, spec 062 R5): reads GET /Sessions with the API key in
// X-Emby-Token and maps the sessions that are transcoding video to the neutral port. Read-only.
// Every failure leaves as a PortError; the key never appears in a message. Field names are
// verified against fixtures only (specs/062-vm-console-resources/deviations.md).
import { type MediaServerPort, PortError, type Transcode } from "@infra-plane/core";

export interface EmbyOptions {
  /** The server name from configuration. */
  readonly name: string;
  /** Origin of Emby, for example "http://emby.example.internal:8096"; a path such as /emby is kept. */
  readonly baseUrl: string;
  /** Sent as `X-Emby-Token`. */
  readonly apiKey: string;
  readonly clock?: () => Date;
}

interface EmbySession {
  Client?: unknown;
  DeviceName?: unknown;
  LastActivityDate?: unknown;
  NowPlayingItem?: { Name?: unknown } | null;
  TranscodingInfo?: {
    VideoCodec?: unknown;
    IsVideoDirect?: unknown;
    HardwareAccelerationType?: unknown;
  } | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

export const createEmbyMediaServer = (opts: EmbyOptions): MediaServerPort => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const clock = opts.clock ?? (() => new Date());

  const getSessions = async (deadline: Date): Promise<EmbySession[]> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
    let res: Response;
    try {
      res = await fetch(new URL(`${prefix}/Sessions`, base.origin), {
        method: "GET",
        headers: { Accept: "application/json", "X-Emby-Token": opts.apiKey },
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
      throw new PortError("Invalid", `${opts.name} answered ${res.status} for the sessions list`);
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch (err) {
      const timedOut =
        err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new PortError(
        timedOut ? "Unreachable" : "Invalid",
        `${opts.name} returned an unreadable response`,
      );
    }
    if (!Array.isArray(body)) {
      throw new PortError("Invalid", `${opts.name} returned an unexpected response shape`);
    }
    return body as EmbySession[];
  };

  return {
    name: opts.name,
    kind: "emby",
    async listTranscodes(deadline) {
      const now = clock();
      const out: Transcode[] = [];
      for (const s of await getSessions(deadline)) {
        const info = s.TranscodingInfo;
        // A session with no TranscodingInfo plays directly; IsVideoDirect true passes the video
        // through (only the audio is transcoded), so neither is a video transcode.
        if (!info || typeof info !== "object" || info.IsVideoDirect === true) continue;
        const hw = text(info.HardwareAccelerationType);
        const at =
          typeof s.LastActivityDate === "string" ? Date.parse(s.LastActivityDate) : Number.NaN;
        out.push({
          client: text(s.Client) ?? text(s.DeviceName) ?? "unknown",
          item: text(s.NowPlayingItem?.Name),
          videoCodec: text(info.VideoCodec),
          // R5: hardware when a hardware acceleration type is present and not "none".
          hardware: hw !== null && hw.toLowerCase() !== "none",
          at: Number.isNaN(at) ? now : new Date(at),
        });
      }
      return out;
    },
  };
};
