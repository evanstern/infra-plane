// Shared fixtures for the Stack page tests (spec 044).
import type { RuntimeHostState, StackDetail } from "@infra-plane/contracts";
import { cleanup, render } from "@testing-library/react";
import { createMemoryRouter, type RouteObject, RouterProvider } from "react-router";
import { afterEach, vi } from "vitest";
import StackLayout from "../app/routes/estate.stacks.$stack";
import StackOverview from "../app/routes/estate.stacks.$stack._index";

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Layout = StackLayout as unknown as Loose;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

export const host = (over: Partial<RuntimeHostState> = {}): RuntimeHostState => ({
  name: "docker-example-01",
  kind: "fake",
  vmid: 9001,
  capabilities: {
    stacks: true,
    volumes: true,
    networks: true,
    health: true,
    logs: true,
    logsFollow: true,
    restart: true,
    stop: true,
  },
  reachable: true,
  readAt: "2026-12-11T10:00:00Z",
  error: null,
  stacks: [{ name: "demo-shop", workloads: 2, running: 1, notRunning: 1, unhealthy: 1 }],
  ...over,
});

export const workload = (
  id: string,
  over: Partial<StackDetail["workloads"][number]> = {},
): StackDetail["workloads"][number] => ({
  host: "docker-example-01",
  stack: "demo-shop",
  id,
  name: `demo-shop-${id}`,
  image: { ref: `registry.example.internal/${id}:1.2`, digest: null },
  state: "running",
  health: "healthy",
  startedAt: "2026-12-11T09:00:00Z",
  restartCount: 2,
  observedAt: "2026-12-11T10:00:00Z",
  ...over,
});

export const detail = (over: Partial<StackDetail> = {}): StackDetail => ({
  host: "docker-example-01",
  name: "demo-shop",
  vmid: 9001,
  reachable: true,
  readAt: "2026-12-11T10:00:00Z",
  error: null,
  workloads: [
    workload("web", { health: "unhealthy" }),
    workload("db", { state: "exited", health: null, startedAt: null, restartCount: 0 }),
  ],
  volumes: [
    {
      host: "docker-example-01",
      name: "shop-data",
      driver: "local",
      mounts: [{ workloadId: "db", path: "/var/lib/data" }],
    },
  ],
  networks: [
    { host: "docker-example-01", name: "shop-net", driver: "bridge", workloadIds: ["web", "db"] },
  ],
  ...over,
});

export function layoutData(
  over: { host?: RuntimeHostState; detail?: StackDetail; tabs?: string[] } = {},
) {
  return {
    host: over.host ?? host(),
    detail: over.detail ?? detail(),
    vm: { vmid: 9001, name: "vm-example-01", node: "node-example-01" },
    key: "docker-example-01/demo-shop",
    tabs: over.tabs ?? ["overview", "logs"],
  };
}

export const BASE = "/estate/stacks/docker-example-01%2Fdemo-shop";

export function renderAt(path: string, data = layoutData(), tabRoutes: RouteObject[] = []) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "estate/stacks/:stack",
            element: <Layout loaderData={data} />,
            children: [{ index: true, element: <StackOverview /> }, ...tabRoutes],
          },
          { path: "plans/:id", element: <p>plan page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
