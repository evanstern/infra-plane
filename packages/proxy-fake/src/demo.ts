// The demo proxy (spec 074 SC-001): against the demo declarations (`DEMO_ROUTES`) it shows one
// changed route (`shop`, live with an old target), one missing (`wiki`), one in sync (`docs`) and
// one extra (`legacy`, live but not declared).
import type { ResolvedRoute } from "@infra-plane/core";
import { createFakeProxy, type FakeProxy, renderFakeRoute } from "./fake.js";

/** The routes the demo declarations hold, resolved. */
export const DEMO_ROUTES: readonly ResolvedRoute[] = [
  {
    name: "shop",
    hosts: ["shop.example.internal"],
    path: null,
    target: "http://192.0.2.20:8080",
    entryPoints: ["websecure"],
    middlewares: [],
    tls: true,
  },
  {
    name: "wiki",
    hosts: ["wiki.example.internal"],
    path: null,
    target: "http://192.0.2.21:3000",
    entryPoints: ["websecure"],
    middlewares: ["auth"],
    tls: true,
  },
  {
    name: "docs",
    hosts: ["docs.example.internal"],
    path: "/guide",
    target: "http://192.0.2.22:80",
    entryPoints: ["web"],
    middlewares: [],
    tls: false,
  },
];

export const createDemoProxy = (id = "edge"): FakeProxy => {
  const [shop, , docs] = DEMO_ROUTES;
  if (!shop || !docs) throw new Error("demo routes are missing");
  const legacy: ResolvedRoute = { ...shop, name: "legacy", hosts: ["legacy.example.internal"] };
  return createFakeProxy({
    id,
    live: [
      {
        name: "shop",
        content: renderFakeRoute({ ...shop, target: "http://192.0.2.99:8080" }).content,
      },
      { name: "docs", content: renderFakeRoute(docs).content },
      { name: "legacy", content: renderFakeRoute(legacy).content },
    ],
  });
};
