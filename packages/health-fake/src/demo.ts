// Demo data for the fake health sources: checks and host metrics placed on the demo runtime's two
// hosts and stacks (runtime-fake) and on the fake hypervisor's VMs 9001 and 9002 (hypervisor-fake),
// so every state and finding of spec 045 has an example. Names are placeholders (ADR-0002).
import { createFakeCheckSource, type FakeCheckSource } from "./check.js";
import { createFakeMetricsSource, type FakeMetricsSource } from "./metrics.js";

export interface DemoHealth {
  readonly checks: FakeCheckSource;
  readonly metrics: FakeMetricsSource;
}

const ok = (n: number): string => "+".repeat(n);

/**
 * The runtime hosts are `docker-example-01` (stacks shop, proxy) and `docker-example-02` (stack
 * metrics); the VMs are `demo-web` (9001) and `demo-db` (9002). A check's group is its host or VM
 * name and its name is a stack, the placement default of research R7.
 */
export const createDemoHealth = (opts: { clock?: () => Date } = {}): DemoHealth => {
  const base = opts.clock ? { clock: opts.clock } : {};
  const checks = createFakeCheckSource({
    ...base,
    name: "demo-checks",
    kind: "fake",
    checks: [
      // up
      { id: "demo_shop", group: "docker-example-01", name: "shop", pattern: ok(30) },
      { id: "demo_proxy", group: "docker-example-01", name: "proxy", kind: "tcp", pattern: ok(30) },
      // down: the last results failed
      {
        id: "demo_cache",
        group: "docker-example-01",
        name: "cache",
        kind: "tcp",
        pattern: `--${ok(20)}`,
        failedCondition: "[CONNECTED] == true",
      },
      // flapping: many state changes
      {
        id: "demo_metrics",
        group: "docker-example-02",
        name: "metrics",
        pattern: "+-+-+--++-+-+++-+-++",
        failedCondition: "[RESPONSE_TIME] < 300",
      },
      // silent: the monitor stopped producing results long ago
      { id: "demo_scratch", group: "docker-example-01", name: "scratch", pattern: ok(10) },
      // never fails: a daily reachability check with 50 days of clean history
      {
        id: "demo_legacy",
        group: "docker-example-02",
        name: "legacy",
        intervalSec: 86_400,
        pattern: ok(50),
      },
      // placed on a VM by name
      { id: "demo_web_ssh", group: "demo-web", name: "ssh", kind: "tcp", pattern: ok(30) },
      { id: "demo_db_dns", group: "demo-db", name: "dns", kind: "dns", pattern: ok(30) },
      // cannot be placed: no host or VM of that name
      { id: "demo_orphan", group: "nowhere-example", name: "orphan", pattern: ok(30) },
    ],
  });
  checks.silence("demo_scratch", { minutes: 45 });

  const metrics = createFakeMetricsSource({
    ...base,
    name: "demo-metrics",
    kind: "fake",
    hosts: [
      { id: "m1", name: "docker-example-01", cpuPct: 14.2, memPct: 41.5, diskPct: 55.3 },
      { id: "m2", name: "docker-example-02", cpuPct: 63.9, memPct: 72.1, diskPct: 83.4 },
      { id: "m3", name: "demo-web", cpuPct: 5.1, memPct: 33, diskPct: 91.2 },
      { id: "m4", name: "demo-db", status: "down", cpuPct: null, memPct: null, diskPct: null },
    ],
    containers: [
      { host: "docker-example-01", name: "shop-web-1", cpuPct: 3.2, memBytes: 180_000_000 },
      { host: "docker-example-01", name: "shop-cache-1", cpuPct: 0.4, memBytes: 40_000_000 },
      { host: "docker-example-01", name: "proxy-edge-1", cpuPct: 0.9, memBytes: 25_000_000 },
      { host: "docker-example-02", name: "metrics-prom-1", cpuPct: 12.5, memBytes: 900_000_000 },
    ],
  });
  return { checks, metrics };
};
