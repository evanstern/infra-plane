// Media-server wiring (spec 062, FR-003): builds the adapters named by the configuration and
// places each on an entity. Unset configuration builds nothing. An API key is read once from the
// environment variable its entry names; nothing here logs it.
import type { MediaPlacement, MediaServerPort } from "@infra-plane/core";
import { createEmbyMediaServer } from "@infra-plane/media-emby";
import { createFakeMediaServer } from "@infra-plane/media-fake";
import type { Config, Env } from "./config.js";

export interface MediaWiringOptions {
  readonly clock?: () => Date;
  /** Where each server's `tokenEnv` is read from. Default: process.env. */
  readonly env?: Env;
}

/** The demo's media server runs on the GPU VM of the fake hypervisor (D6). */
export const DEMO_MEDIA_ENTITY = "vm:9003";

/** The placements for the configuration, or null when no media server is configured. */
export const buildMedia = (
  config: Config,
  options: MediaWiringOptions,
): MediaPlacement[] | null => {
  const mc = config.media;
  if (mc === null) return null;
  const clock = options.clock ?? (() => new Date());
  const env = options.env ?? process.env;
  if (mc.source === "fake") {
    return [
      { port: createFakeMediaServer({ name: "media-example", clock }), entity: DEMO_MEDIA_ENTITY },
    ];
  }
  return mc.servers.map((s): MediaPlacement => {
    let port: MediaServerPort;
    if (s.kind === "fake") port = createFakeMediaServer({ name: s.name, clock });
    else {
      port = createEmbyMediaServer({
        name: s.name,
        baseUrl: s.url as string,
        apiKey: env[s.tokenEnv as string] as string,
        clock,
      });
    }
    return { port, entity: s.entity };
  });
};
