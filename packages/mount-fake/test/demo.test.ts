import { describe, expect, it } from "vitest";
import { createDemoMounts } from "../src/index.js";

const far = () => new Date(Date.now() + 5000);

describe("demo mounts", () => {
  it("declares three client mounts on demo VMs, all probing ok, with remount", async () => {
    const demo = createDemoMounts();
    expect(demo.mounts).toHaveLength(3);
    expect(demo.probe.capabilities().remount).toBe(true);
    for (const m of demo.mounts) {
      expect(m.host.endsWith(".example.internal")).toBe(true);
      expect(m.share).toMatch(/^nas-[ab]\//);
      const [r] = await demo.probe.probe(
        m.host,
        [{ mountPoint: m.mountPoint, mode: m.mode }],
        far(),
      );
      expect(r?.state).toBe("ok");
    }
  });

  it("can be made stale and remounted", async () => {
    const demo = createDemoMounts();
    const m = demo.mounts[0];
    if (!m) throw new Error("no demo mount");
    demo.probe.setState(m.host, m.mountPoint, "stale");
    await demo.probe.remount(m.host, m.mountPoint, far());
    const [r] = await demo.probe.probe(m.host, [{ mountPoint: m.mountPoint, mode: m.mode }], far());
    expect(r?.state).toBe("ok");
  });
});
