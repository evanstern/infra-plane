// Demo data for the fake runtime: two hosts placed on the fake hypervisor's VMs (9001 and 9002).
import { createFakeRuntime, type FakeRuntime } from "./fake.js";

export interface DemoRuntimeHost {
  readonly runtime: FakeRuntime;
  /** The VM the host runs on, as the hosts file's `vmid` would say. */
  readonly vmid: number;
}

export const createDemoRuntimes = (opts: { clock?: () => Date } = {}): DemoRuntimeHost[] => {
  const clock = opts.clock;
  const base = clock ? { clock } : {};
  const web = createFakeRuntime({
    ...base,
    name: "docker-example-01",
    kind: "fake",
    stacks: [
      {
        name: "shop",
        workloads: [
          {
            id: "demo-shop-web",
            unit: "web",
            name: "shop-web-1",
            image: { ref: "registry.example.internal/shop/web:4.2.0", digest: "sha256:1111aaaa" },
            health: "healthy",
            uptimeMinutes: 4300,
            restartCount: 1,
            logCap: { maxBytes: 10_000_000 },
          },
          {
            id: "demo-shop-worker",
            unit: "worker",
            name: "shop-worker-1",
            image: {
              ref: "registry.example.internal/shop/worker:4.2.0",
              digest: "sha256:2222bbbb",
            },
            state: "exited",
            restartCount: 3,
            logCap: { maxBytes: null },
          },
          {
            id: "demo-shop-cache",
            unit: "cache",
            name: "shop-cache-1",
            image: { ref: "registry.example.internal/mirror/redis:7", digest: null },
            health: "unhealthy",
            uptimeMinutes: 900,
          },
        ],
      },
      {
        name: "proxy",
        workloads: [
          {
            id: "demo-proxy-edge",
            unit: "edge",
            name: "proxy-edge-1",
            image: { ref: "registry.example.internal/mirror/caddy:2", digest: "sha256:3333cccc" },
            health: "healthy",
            uptimeMinutes: 20000,
            logCap: { maxBytes: 10_000_000 },
          },
        ],
      },
    ],
    ungrouped: [
      {
        id: "demo-loose-tool",
        name: "scratch-tool",
        image: { ref: "registry.example.internal/tools/scratch:latest" },
        uptimeMinutes: 60,
      },
    ],
    volumes: [
      {
        name: "shop_db",
        mounts: [{ workloadId: "demo-shop-web", path: "/var/lib/shop" }],
      },
      {
        name: "proxy_data",
        mounts: [{ workloadId: "demo-proxy-edge", path: "/data" }],
      },
      // Mounted by a workload of each stack, so the dependency map has a shared volume (spec 055).
      {
        name: "shared_assets",
        mounts: [
          { workloadId: "demo-shop-web", path: "/srv/assets" },
          { workloadId: "demo-proxy-edge", path: "/srv/assets" },
        ],
      },
    ],
    networks: [
      {
        name: "shop_default",
        workloadIds: ["demo-shop-web", "demo-shop-worker", "demo-shop-cache"],
      },
      // The shop's web workload joins the edge network, which the proxy shares (spec 055).
      { name: "edge", driver: "bridge", workloadIds: ["demo-proxy-edge", "demo-shop-web"] },
    ],
    logs: {
      "demo-shop-web": [
        "starting shop-web 4.2.0",
        "connected to cache",
        "listening on :8080",
        "GET /healthz 200",
        "GET / 200",
        "WARN slow query (812 ms)",
        "GET /cart 200",
      ],
      "demo-shop-worker": [
        "worker started",
        "job 41 done",
        "job 42 failed: upstream timeout",
        "worker exited",
      ],
      "demo-shop-cache": ["Ready to accept connections", "WARN overcommit_memory is not set"],
      "demo-proxy-edge": ["serving on :443", "certificate valid"],
    },
  });
  // The second host's runtime cannot report networks or health: those sections stay absent.
  const db = createFakeRuntime({
    ...base,
    name: "docker-example-02",
    kind: "fake",
    without: ["networks", "health"],
    stacks: [
      {
        name: "metrics",
        workloads: [
          {
            id: "demo-metrics-prom",
            unit: "prom",
            name: "metrics-prom-1",
            image: {
              ref: "registry.example.internal/mirror/prometheus:2",
              digest: "sha256:4444dddd",
            },
            uptimeMinutes: 7000,
          },
        ],
      },
    ],
    volumes: [
      { name: "prom_data", mounts: [{ workloadId: "demo-metrics-prom", path: "/prometheus" }] },
    ],
    logs: { "demo-metrics-prom": ["server ready", "compaction complete"] },
  });
  return [
    { runtime: web, vmid: 9001 },
    { runtime: db, vmid: 9002 },
  ];
};
