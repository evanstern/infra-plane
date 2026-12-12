import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeMediaServer } from "../src/index.js";

describe("fake media server", () => {
  it("serves two demo transcodes, one in software", async () => {
    const server = createFakeMediaServer({ name: "media-example" });
    const list = await server.listTranscodes(new Date(Date.now() + 1000));
    expect(list.map((t) => t.hardware).sort()).toEqual([false, true]);
    expect(server.kind).toBe("fake");
  });

  it("can be told to stop, start and fail", async () => {
    const server = createFakeMediaServer({ name: "media-example" });
    const deadline = new Date(Date.now() + 1000);
    server.setTranscodes([]);
    expect(await server.listTranscodes(deadline)).toEqual([]);
    server.setUnreachable(true);
    await expect(server.listTranscodes(deadline)).rejects.toBeInstanceOf(PortError);
  });
});
