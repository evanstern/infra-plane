import { imageUpdateSourceContract } from "@infra-plane/core/test/contract";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { createFakeForge } from "@infra-plane/forge-fake";
import { createRenovateSource } from "../src/index.js";
import { pr, RENOVATE_PATCH, REPO } from "./fixtures.js";

imageUpdateSourceContract("image-updates-renovate", async () => {
  const forge = createFakeForge({
    pullRequests: [pr({ number: 5, body: RENOVATE_PATCH })],
    commits: [],
  });
  const desiredState = createFakeDesiredState({
    id: "iac",
    stacks: [
      {
        host: "node-a",
        stack: "shop",
        units: [{ name: "worker", image: "registry.example.internal/shop/worker:4.2.0" }],
      },
    ],
  });
  return {
    port: createRenovateSource({ id: "bot", forge, desiredState, repos: [REPO] }),
    expected: { id: "bot", adapter: "renovate-pr", proposes: true },
    expectedIds: ["registry.example.internal/shop/worker@4.2.1"],
    async breakSource() {
      forge.setDown(true);
      return async () => forge.setDown(false);
    },
    async cleanup() {},
  };
});
