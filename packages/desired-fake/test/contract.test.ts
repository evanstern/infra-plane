import { desiredStateContract } from "@infra-plane/core/test/contract";
import { createFakeDesiredState } from "../src/index.js";

const stacks = [
  {
    host: "docker-example-01",
    stack: "web",
    units: [
      { name: "app", image: "example.internal/web:1.0" },
      { name: "db", image: "example.internal/db:16" },
    ],
  },
  { host: "docker-example-02", stack: "metrics", units: [{ name: "prom", image: null }] },
];

desiredStateContract("desired-fake", async () => ({
  port: createFakeDesiredState({ id: "fake-repo", stacks }),
  expected: {
    id: "fake-repo",
    adapter: "fake",
    role: "declared",
    units: true,
    stacks,
    withUnits: stacks[0] as NonNullable<(typeof stacks)[0]>,
  },
  async unreadable() {
    return {
      port: createFakeDesiredState({
        id: "fake-repo",
        stacks,
        issues: [
          {
            file: "services/docker-example-01/broken/compose.yaml",
            message: "line 3: mapping values are not allowed here",
            host: "docker-example-01",
            stack: "broken",
          },
        ],
      }),
      file: "services/docker-example-01/broken/compose.yaml",
      stack: { host: "docker-example-01", stack: "broken" },
    };
  },
  unreachable() {
    const f = createFakeDesiredState({ id: "fake-repo", stacks });
    f.setUnreachable(true);
    return f;
  },
  async cleanup() {},
}));

desiredStateContract("desired-fake (on-host, no units)", async () => ({
  port: createFakeDesiredState({
    id: "fake-disk",
    role: "on-host",
    units: false,
    stacks: [{ host: "docker-example-01", stack: "web" }],
  }),
  expected: {
    id: "fake-disk",
    adapter: "fake",
    role: "on-host",
    units: false,
    stacks: [{ host: "docker-example-01", stack: "web" }],
  },
  async cleanup() {},
}));
