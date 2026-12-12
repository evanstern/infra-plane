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

const web = { host: "docker-example-01", stack: "web" };
const compose = (tag: string) => `services:\n  app:\n    image: example.internal/web:${tag}\n`;
const revisions = {
  "docker-example-01/web": [
    { revision: "rev-a", files: [{ path: "web/compose.yaml", content: compose("1.0") }] },
    { revision: "rev-b", files: [{ path: "web/compose.yaml", content: compose("2.0") }] },
  ],
};
const expected = {
  id: "fake-repo",
  adapter: "fake",
  role: "declared",
  units: true,
  stacks,
} as const;

desiredStateContract("desired-fake (revisions, with history)", async () => ({
  port: createFakeDesiredState({ id: "fake-repo", stacks, revisions }),
  expected,
  revisions: {
    stack: web,
    kind: "git",
    history: true,
    current: { path: "web/compose.yaml", contains: "web:2.0" },
    older: {
      revision: "rev-a",
      path: "web/compose.yaml",
      contains: "web:1.0",
      notContains: "web:2.0",
    },
  },
  async cleanup() {},
}));

desiredStateContract("desired-fake (revisions, no history)", async () => ({
  port: createFakeDesiredState({ id: "fake-repo", stacks, revisions, history: false }),
  expected,
  revisions: {
    stack: web,
    kind: "git",
    history: false,
    current: { path: "web/compose.yaml", contains: "web:2.0" },
  },
  async cleanup() {},
}));

desiredStateContract("desired-fake (no files)", async () => ({
  port: createFakeDesiredState({ id: "fake-repo", stacks }),
  expected,
  noFiles: true,
  async cleanup() {},
}));
