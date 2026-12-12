// Shared fixtures for the Service page tests (spec 046).
import type { TimelineEventView } from "@infra-plane/contracts";
import { cleanup, render } from "@testing-library/react";
import { createMemoryRouter, type RouteObject, RouterProvider } from "react-router";
import { afterEach, vi } from "vitest";
import type { ServiceLayoutData } from "../app/lib/service-layout";
import ServiceLayout from "../app/routes/estate.services.$service";
import ServiceOverview from "../app/routes/estate.services.$service._index";
import { shopEntry, shopRow } from "./coverage-fixtures";
import { detail, host } from "./stack-fixtures";

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const Layout = ServiceLayout as unknown as Loose;
const Overview = ServiceOverview as unknown as Loose;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

export const change: TimelineEventView = {
  id: "e1",
  at: "2026-12-11T09:30:00Z",
  kind: "plan.proposed",
  actor: { kind: "operator", subject: "ada", issuer: "https://idp.example.internal" },
  via: null,
  summary: "Restarted demo-shop-web",
  entity: "stack:docker-example-01/demo-shop",
  outcome: "ok",
  link: "/plans/p1",
  source: "audit",
};

export const ALL_TABS = ["overview", "backups", "health", "changes", "logs", "docs"];

export function serviceLayout(over: Partial<ServiceLayoutData> = {}): ServiceLayoutData {
  return {
    name: "shop",
    entry: shopEntry,
    tabs: ALL_TABS,
    stack: {
      host: host(),
      detail: detail(),
      vm: { vmid: 9001, name: "vm-example-01", node: "node-example-01" },
      key: "docker-example-01/demo-shop",
    },
    placementMissing: false,
    vm: { vmid: 9001, name: "vm-example-01", node: "node-example-01" },
    row: shopRow,
    health: null,
    backupKey: "service:shop",
    recent: [change],
    disagreements: [],
    ...over,
  };
}

export const BASE = "/estate/services/shop";

export function renderService(
  path: string,
  data: ServiceLayoutData = serviceLayout(),
  tabRoutes: RouteObject[] = [],
) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "estate/services/:service",
            element: <Layout loaderData={data} />,
            children: [{ index: true, element: <Overview loaderData={undefined} /> }, ...tabRoutes],
          },
          { path: "estate/stacks/:stack", element: <p>stack page</p> },
          { path: "estate/vms/:vmid", element: <p>vm page</p> },
          { path: "plans/:id", element: <p>plan page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
