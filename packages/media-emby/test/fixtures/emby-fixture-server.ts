// A fixture Emby API, written from research R5 and recalled field names; see
// specs/062-vm-console-resources/deviations.md. All names and the key are invented. Listens on
// 127.0.0.1 on an ephemeral port and serves GET /Sessions (also under /emby).
import { createServer, type Server } from "node:http";

export const FIXTURE_API_KEY = "fixture-emby-api-key-do-not-leak";

export type FxSession = Record<string, unknown>;

export const seedSessions = (): FxSession[] => [
  // A software video transcode.
  {
    Id: "s1",
    Client: "Example Web",
    DeviceName: "Laptop",
    LastActivityDate: "2026-12-12T10:00:00.0000000Z",
    NowPlayingItem: { Name: "Example Film", Type: "Movie" },
    TranscodingInfo: {
      VideoCodec: "h264",
      IsVideoDirect: false,
      TranscodeReasons: ["ContainerNotSupported"],
    },
  },
  // A hardware video transcode.
  {
    Id: "s2",
    Client: "Example TV",
    DeviceName: "Living room",
    LastActivityDate: "2026-12-12T10:00:05.0000000Z",
    NowPlayingItem: { Name: "Example Episode", Type: "Episode" },
    TranscodingInfo: {
      VideoCodec: "hevc",
      IsVideoDirect: false,
      HardwareAccelerationType: "vaapi",
    },
  },
  // Audio-only transcode: the video is passed through, so not a video transcode.
  {
    Id: "s3",
    Client: "Example Phone",
    NowPlayingItem: { Name: "Example Clip" },
    TranscodingInfo: { VideoCodec: "h264", IsVideoDirect: true, AudioCodec: "aac" },
  },
  // Direct play: no TranscodingInfo.
  { Id: "s4", Client: "Example Player", NowPlayingItem: { Name: "Example Direct" } },
  // Idle session: nothing playing.
  { Id: "s5", Client: "Example Remote" },
];

export interface EmbyFixture {
  readonly url: string;
  /** Requests seen, as "METHOD path" with the token header's presence noted by the tests. */
  readonly requests: { path: string; token: string | undefined }[];
  close(): Promise<void>;
}

export const startEmbyFixture = async (
  opts: { sessions?: FxSession[]; key?: string } = {},
): Promise<EmbyFixture> => {
  const sessions = opts.sessions ?? seedSessions();
  const key = opts.key ?? FIXTURE_API_KEY;
  const requests: EmbyFixture["requests"] = [];
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://fixture").pathname;
    const token = req.headers["x-emby-token"];
    requests.push({ path, token: typeof token === "string" ? token : undefined });
    if (path !== "/Sessions" && path !== "/emby/Sessions") {
      res.writeHead(404).end("not found");
      return;
    }
    if (token !== key) {
      res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({}));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(sessions));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (addr === null || typeof addr === "string") throw new Error("fixture did not bind");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
