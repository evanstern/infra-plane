import { runtimeContract } from "@infra-plane/core/test/contract";
import { createFakeRuntime } from "../src/index.js";

const build = () =>
  createFakeRuntime({
    name: "docker-example-01",
    kind: "fake",
    stacks: [
      {
        name: "web",
        workloads: [
          {
            id: "wl-web-1",
            name: "web-1",
            unit: "web",
            image: { ref: "example.internal/web:1.0", digest: "sha256:aaa" },
            health: "healthy",
          },
          {
            id: "wl-web-2",
            name: "web-2",
            image: { ref: "example.internal/web:1.0" },
            logCap: { maxBytes: 10_000_000 },
          },
        ],
      },
    ],
    ungrouped: [
      {
        id: "wl-loose",
        name: "loose",
        image: { ref: "example.internal/tool:2" },
        logCap: { maxBytes: null },
      },
    ],
    logs: { "wl-web-1": ["booting", "listening", "request ok", "request ok again"] },
  });

const harness = (rt: ReturnType<typeof build>) => async () => {
  const lines = await rt.logs("wl-web-1", { tail: 100 });
  const sinceAt = lines[2]?.at ?? new Date();
  return {
    runtime: rt,
    fixtures: {
      running: { id: "wl-web-1", stack: "web" },
      ungrouped: { id: "wl-loose" },
      unit: { id: "wl-web-1", unit: "web" },
      missingId: "nope",
      logCap: { id: "wl-loose", expected: { maxBytes: null } },
      logs: {
        id: "wl-web-1",
        texts: ["booting", "listening", "request ok", "request ok again"],
        since: { at: sinceAt, texts: ["request ok", "request ok again"] },
      },
    },
    unreachable: () => {
      const dead = build();
      dead.setUnreachable(true);
      return dead;
    },
    emitLine: async (id: string, text: string) => {
      rt.emitLine(id, text);
    },
    async cleanup() {},
  };
};

runtimeContract("runtime-fake", async () => harness(build())());

runtimeContract("runtime-fake without optional capabilities", async () => {
  const rt = build();
  rt.dropCapability("networks");
  rt.dropCapability("volumes");
  rt.dropCapability("health");
  rt.dropCapability("logsFollow");
  return harness(rt)();
});
