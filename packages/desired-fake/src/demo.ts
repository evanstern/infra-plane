// Demo declarations for the fake runtime's stacks (`createDemoRuntimes`, spec 056 quickstart): the
// repository declares the shop and the proxy; the proxy's image is declared at a newer tag than the
// one running, the shop declares no cache although one runs, and the metrics stack is not declared
// at all. Everything else is in sync.
import { createFakeDesiredState, type FakeDesiredState } from "./fake.js";

export const createDemoDesiredState = (id = "demo-repo"): FakeDesiredState =>
  createFakeDesiredState({
    id,
    stacks: [
      {
        host: "docker-example-01",
        stack: "shop",
        units: [
          { name: "web", image: "registry.example.internal/shop/web:4.2.0" },
          { name: "worker", image: "registry.example.internal/shop/worker:4.2.0" },
        ],
      },
      {
        host: "docker-example-01",
        stack: "proxy",
        units: [{ name: "edge", image: "registry.example.internal/mirror/caddy:2.7" }],
      },
    ],
  });
