// Spec 095 T001: APP_PAGE_PATTERNS cannot drift from the web app's route config.
import { APP_PAGE_PATTERNS } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import routes from "../app/routes";

interface RouteNode {
  path?: string;
  index?: boolean;
  children?: RouteNode[];
}

/** Redirect routes: old addresses (spec 032 D3), not pages anyone should be sent to. */
const NOT_PAGES = new Set(["/vms/:vmid", "/backups", "/backups/:key"]);

/** Every full path; a child of a parent that has an index route is a tab, written `:tab`. */
function flatten(nodes: readonly RouteNode[], prefix: string, out: Set<string>): void {
  for (const n of nodes) {
    if (n.index) continue;
    const full = `${prefix}/${n.path ?? ""}`.replace(/\/+$/, "") || "/";
    out.add(full);
    const kids = n.children ?? [];
    if (kids.length === 0) continue;
    if (kids.some((k) => k.index)) {
      for (const k of kids) if (!k.index) out.add(`${full}/:tab`);
    } else {
      flatten(kids, full, out);
    }
  }
}

describe("APP_PAGE_PATTERNS", () => {
  const found = new Set<string>(["/"]);
  flatten(routes as RouteNode[], "", found);
  const pages = [...found].filter((p) => !NOT_PAGES.has(p));

  it("lists every page route of routes.ts", () => {
    expect(pages.filter((p) => !APP_PAGE_PATTERNS.includes(p))).toEqual([]);
  });

  it("has no pattern without a route", () => {
    expect(APP_PAGE_PATTERNS.filter((p) => !pages.includes(p))).toEqual([]);
  });
});
