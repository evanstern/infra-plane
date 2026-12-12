// The demo image source (spec 075 SC-001, quickstart): against the demo desired state it reports
// one major update with no pull request (the one the operator can open a bump for), one minor
// update that an update bot's pull request already carries, and one patch update with release notes
// the model summarises. Stack names match `createDemoDesiredState` of desired-fake.
import type { SourceFinding } from "@infra-plane/core";
import { createFakeImageSource, type FakeImageSource } from "./fake.js";

const HOST = "docker-example-01";

export const DEMO_FINDINGS: readonly SourceFinding[] = [
  {
    image: "registry.example.internal/shop/web",
    current: "4.2.0",
    candidate: "5.0.0",
    updateType: "major",
    uses: [{ host: HOST, stack: "shop", unit: "web", file: "shop/compose.yaml", line: 3 }],
    notes: {
      text: [
        "## 5.0.0",
        "- Breaking: the /v1 API is removed; clients must use /v2.",
        "- Security: fixes a session fixation issue.",
        "- Adds a new settings page.",
      ].join("\n"),
      url: "https://notes.example.internal/shop/web/releases/5.0.0",
    },
    proposal: null,
  },
  {
    image: "registry.example.internal/mirror/caddy",
    current: "2.7",
    candidate: "2.8",
    updateType: "minor",
    uses: [{ host: HOST, stack: "proxy", unit: "edge", file: "proxy/compose.yaml", line: 3 }],
    notes: { text: null, url: "https://notes.example.internal/mirror/caddy/releases/2.8" },
    proposal: {
      kind: "pull-request",
      repo: "owner/repo",
      number: 12,
      url: "https://forge.example.internal/owner/repo/pull/12",
      state: "open",
    },
  },
  {
    image: "registry.example.internal/shop/worker",
    current: "4.2.0",
    candidate: "4.2.1",
    updateType: "patch",
    uses: [{ host: HOST, stack: "shop", unit: "worker", file: "shop/compose.yaml", line: 5 }],
    notes: {
      text: "## 4.2.1\n- Fixes a crash when a job has no payload.\n- Updates a base library.",
      url: "https://notes.example.internal/shop/worker/releases/4.2.1",
    },
    proposal: null,
  },
];

export const createDemoImageSource = (id = "demo"): FakeImageSource =>
  createFakeImageSource({ id, findings: DEMO_FINDINGS });
