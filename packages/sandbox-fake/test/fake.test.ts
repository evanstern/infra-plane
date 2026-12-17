import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeSandbox, demoHandlers } from "../src/index.js";

const spec = {
  image: "check-tools",
  cpu: 1,
  memoryMb: 512,
  diskMb: 2048,
  network: "none" as const,
  idleSec: 600,
  labels: {},
};

describe("sandbox-fake", () => {
  it("the compose stand-in inspects the file that was put", async () => {
    const port = createFakeSandbox();
    const sb = await port.open(spec);
    const run = () =>
      port.exec(sb, ["docker", "compose", "config", "-q"], { cwd: "/work", timeoutSec: 5 });
    await port.putFile(
      sb,
      "/work/compose.yaml",
      new TextEncoder().encode("services:\n  web:\n    image: nginx\n"),
    );
    expect((await run()).exitCode).toBe(0);
    await port.putFile(
      sb,
      "/work/compose.yaml",
      new TextEncoder().encode("services:\n  web:\n    image:\n"),
    );
    const bad = await run();
    expect(bad.exitCode).toBe(1);
    expect(bad.stderr).toContain("services.web.image");
  });

  it("caps each stream at 64 KiB and says so", async () => {
    const port = createFakeSandbox({
      handlers: { big: () => ({ exitCode: 0, stdout: "x".repeat(100_000) }) },
    });
    const sb = await port.open(spec);
    const r = await port.exec(sb, ["big"], { timeoutSec: 5 });
    expect(r.stdout.length).toBe(65536);
    expect(r.truncated).toBe(true);
  });

  it("refuses when it has no room, and an unknown command exits 127", async () => {
    const port = createFakeSandbox({ room: 1, handlers: demoHandlers() });
    const sb = await port.open(spec);
    await expect(port.open(spec)).rejects.toBeInstanceOf(PortError);
    expect((await port.exec(sb, ["missing"], { timeoutSec: 5 })).exitCode).toBe(127);
  });

  it("can fail to close and can plant an untracked sandbox", async () => {
    const port = createFakeSandbox();
    const sb = await port.plant(spec);
    port.setFailClose(true);
    await expect(port.close(sb)).rejects.toBeInstanceOf(PortError);
    port.setFailClose(false);
    await port.close(sb);
    expect(await port.listLeftovers()).toEqual([]);
  });
});
