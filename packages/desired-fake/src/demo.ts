// Demo declarations for the fake runtime's stacks (`createDemoRuntimes`, spec 056 quickstart): the
// repository declares the shop and the proxy; the proxy's image is declared at a newer tag than the
// one running, the shop declares no cache although one runs, and the metrics stack is not declared
// at all. Everything else is in sync.
import { createFakeDesiredState, type FakeDesiredState } from "./fake.js";

/** The two revisions of the demo shop (spec 058): web 4.1.0, then web 4.2.0 (the declared one). */
export const DEMO_SHOP_REVISIONS = {
  first: "shop-rev-1",
  second: "shop-rev-2",
} as const;

/** The two revisions of the demo proxy (spec 058): caddy 2, then caddy 2.7 (the declared one). */
export const DEMO_PROXY_REVISIONS = {
  first: "proxy-rev-1",
  second: "proxy-rev-2",
} as const;

const proxyCompose = (tag: string): string =>
  ["services:", "  edge:", `    image: registry.example.internal/mirror/caddy:${tag}`, ""].join(
    "\n",
  );

const shopCompose = (tag: string): string =>
  [
    "services:",
    "  web:",
    `    image: registry.example.internal/shop/web:${tag}`,
    "  worker:",
    `    image: registry.example.internal/shop/worker:${tag}`,
    "",
  ].join("\n");

/**
 * The declared files of the demo at their current revisions, by path. The demo forge holds the same
 * files on its base branch, so a bump pull request (spec 075) has files to change.
 */
export const DEMO_DECLARED_FILES: readonly { readonly path: string; readonly content: string }[] = [
  { path: "shop/compose.yaml", content: shopCompose("4.2.0") },
  { path: "proxy/compose.yaml", content: proxyCompose("2.7") },
];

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
      "docker-example-01/proxy": [
        {
          revision: DEMO_PROXY_REVISIONS.first,
          files: [{ path: "proxy/compose.yaml", content: proxyCompose("2") }],
        },
        {
          revision: DEMO_PROXY_REVISIONS.second,
          files: [{ path: "proxy/compose.yaml", content: proxyCompose("2.7") }],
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
