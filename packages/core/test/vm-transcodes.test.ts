// T011: transcodes of the media servers placed on a VM, directly or through a stack on it.
import { describe, expect, it } from "vitest";
import { createVmTranscodes } from "../src/app/vm-transcodes.js";
import type { MediaServerPort } from "../src/ports/media-server.js";

const server = (name: string, fail = false): MediaServerPort => ({
  name,
  kind: "fake",
  listTranscodes: async () => {
    if (fail) throw new Error("down");
    return [{ client: "TV", item: "Film", videoCodec: "h264", hardware: false, at: new Date() }];
  },
});
const runtime = { host: (name: string) => (name === "docker-a" ? ({ vmid: 7 } as never) : null) };

describe("createVmTranscodes", () => {
  it("reads servers placed on the VM and on a stack that runs on it", async () => {
    const svc = createVmTranscodes({
      placements: [
        { port: server("direct"), entity: "vm:7" },
        { port: server("via-stack"), entity: "stack:docker-a/media" },
        { port: server("elsewhere"), entity: "vm:8" },
        { port: server("unknown-host"), entity: "stack:docker-b/media" },
      ],
      runtime,
    });
    const v = await svc.forVm(7);
    expect(v.servers.map((s) => s.name)).toEqual(["direct", "via-stack"]);
    expect(v.transcodes.map((t) => t.server)).toEqual(["direct", "via-stack"]);
    expect(v.transcodes[0]).toEqual({
      server: "direct",
      client: "TV",
      item: "Film",
      codec: "h264",
      hardware: false,
    });
    expect(svc.serversOn(8)).toEqual([{ name: "elsewhere", kind: "fake" }]);
  });

  it("reports an unreachable server instead of failing", async () => {
    const svc = createVmTranscodes({
      placements: [
        { port: server("ok"), entity: "vm:7" },
        { port: server("bad", true), entity: "vm:7" },
      ],
    });
    const v = await svc.forVm(7);
    expect(v.servers).toEqual([
      { name: "ok", kind: "fake", reachable: true },
      { name: "bad", kind: "fake", reachable: false },
    ]);
    expect(v.transcodes).toHaveLength(1);
  });

  it("answers an empty read for a VM with no media server", async () => {
    const v = await createVmTranscodes({ placements: [] }).forVm(9);
    expect(v.servers).toEqual([]);
    expect(v.transcodes).toEqual([]);
  });
});
