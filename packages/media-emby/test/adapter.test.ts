import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createEmbyMediaServer } from "../src/index.js";
import { FIXTURE_API_KEY, startEmbyFixture } from "./fixtures/emby-fixture-server.js";

const soon = () => new Date(Date.now() + 5_000);

describe("emby media server", () => {
  it("sends the api key in X-Emby-Token and maps sessions to transcodes", async () => {
    const fx = await startEmbyFixture();
    try {
      const emby = createEmbyMediaServer({
        name: "emby-example",
        baseUrl: fx.url,
        apiKey: FIXTURE_API_KEY,
      });
      const list = await emby.listTranscodes(soon());
      expect(emby.kind).toBe("emby");
      expect(fx.requests[0]).toEqual({ path: "/Sessions", token: FIXTURE_API_KEY });
      expect(list.map((t) => [t.client, t.item, t.videoCodec, t.hardware])).toEqual([
        ["Example Web", "Example Film", "h264", false],
        ["Example TV", "Example Episode", "hevc", true],
      ]);
      expect(list[0]?.at.toISOString()).toBe("2026-12-12T10:00:00.000Z");
    } finally {
      await fx.close();
    }
  });

  it("keeps a base path such as /emby and treats hardware type none as software", async () => {
    const fx = await startEmbyFixture({
      sessions: [
        {
          Client: "Example Web",
          TranscodingInfo: { VideoCodec: "h264", HardwareAccelerationType: "none" },
        },
      ],
    });
    try {
      const emby = createEmbyMediaServer({
        name: "emby-example",
        baseUrl: `${fx.url}/emby/`,
        apiKey: FIXTURE_API_KEY,
      });
      const [t] = await emby.listTranscodes(soon());
      expect(fx.requests[0]?.path).toBe("/emby/Sessions");
      expect(t).toMatchObject({ hardware: false, item: null, videoCodec: "h264" });
    } finally {
      await fx.close();
    }
  });

  it("never puts the api key in an error", async () => {
    const fx = await startEmbyFixture();
    try {
      const emby = createEmbyMediaServer({
        name: "emby-example",
        baseUrl: fx.url,
        apiKey: "another-key-that-must-not-leak",
      });
      const err = await emby.listTranscodes(soon()).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(PortError);
      expect((err as PortError).code).toBe("Forbidden");
      expect((err as PortError).message).not.toContain("another-key");
    } finally {
      await fx.close();
    }
  });

  it("answers Invalid for an unexpected body", async () => {
    const fx = await startEmbyFixture({ sessions: { not: "a list" } as never });
    try {
      const emby = createEmbyMediaServer({
        name: "emby-example",
        baseUrl: fx.url,
        apiKey: FIXTURE_API_KEY,
      });
      await expect(emby.listTranscodes(soon())).rejects.toMatchObject({ code: "Invalid" });
    } finally {
      await fx.close();
    }
  });
});
