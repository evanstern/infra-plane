// Demo declarations for the fake runtime's stacks (`createDemoRuntimes`, spec 056 quickstart): the
// repository declares the shop and the proxy; the proxy's image is declared at a newer tag than the
// one running, the shop declares no cache although one runs, and the metrics stack is not declared
// at all. Everything else is in sync.
import { createFakeDesiredState, type FakeDesiredState } from "./fake.js";

/** The two revisions of the demo shop (spec 058): web 4.1.0, then web 4.2.0 (the declared one). */
export const DEMO_SHOP_REVISIONS = {
  first: "demo-shop-rev-1",
  second: "demo-shop-rev-2",
} as const;

const shopCompose = (tag: string): string =>
  [
    "services:",
    "  web:",
    `    image: registry.example.internal/shop/web:${tag}`,
    "  worker:",
    `    image: registry.example.internal/shop/worker:${tag}`,
    "",
  ].join("\n");

export const createDemoDesiredState = (id = "demo-repo"): FakeDesiredState =>
  createFakeDesiredState({
    id,
    revisions: {
      "docker-example-01/shop": [
        {
          revision: DEMO_SHOP_REVISIONS.first,
          files: [{ path: "shop/compose.yaml", content: shopCompose("4.1.0") }],
        },
        {
          revision: DEMO_SHOP_REVISIONS.second,
          files: [{ path: "shop/compose.yaml", content: shopCompose("4.2.0") }],
        },
      ],
    },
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
