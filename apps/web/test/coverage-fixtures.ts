// Shared fixtures for the service and coverage tests (spec 046). Placeholders only.
import type { CatalogEntryView, Coverage, CoverageCell, CoverageRow } from "@infra-plane/contracts";

export const cell = (
  service: string,
  column: CoverageCell["column"],
  family: CoverageCell["family"],
  state: string,
  label: string,
  tab: string,
  reason: string | null = null,
): CoverageCell => ({
  column,
  family,
  state,
  label,
  href: `/estate/services/${service}/${tab}`,
  reason,
});

export const shopRow: CoverageRow = {
  service: "shop",
  displayName: "The shop",
  entity: "service:shop",
  gaps: 1,
  cells: [
    {
      column: "needs-you",
      family: "count",
      state: "2",
      label: "2 need you",
      href: "/inbox",
      reason: null,
    },
    cell("shop", "monitored", "check", "up", "Up", "health"),
    cell("shop", "backed-up", "verification", "verified", "Verified", "backups"),
    cell("shop", "restore-tested", "restore-proof", "passed", "Passed", "backups"),
    cell("shop", "documented", "coverage", "covered", "Documented", "docs"),
    cell("shop", "image-pinned", "coverage", "covered", "Pinned", "overview"),
    cell(
      "shop",
      "log-capped",
      "coverage",
      "gap",
      "Uncapped",
      "logs",
      "Logs grow without a cap: worker.",
    ),
  ],
};

export const proxyRow: CoverageRow = {
  service: "proxy",
  displayName: null,
  entity: "service:proxy",
  gaps: 0,
  cells: [
    {
      column: "needs-you",
      family: "count",
      state: "0",
      label: "Nothing",
      href: "/inbox",
      reason: null,
    },
    cell("proxy", "monitored", "check", "up", "Up", "health"),
    cell(
      "proxy",
      "backed-up",
      "coverage",
      "not-applicable",
      "Not applicable",
      "backups",
      "stateless",
    ),
    cell(
      "proxy",
      "restore-tested",
      "coverage",
      "not-applicable",
      "Not applicable",
      "backups",
      "stateless",
    ),
    cell("proxy", "documented", "coverage", "covered", "Documented", "docs"),
    cell("proxy", "image-pinned", "coverage", "covered", "Pinned", "overview"),
    cell("proxy", "log-capped", "coverage", "covered", "Capped", "logs"),
  ],
};

export const COVERAGE: Coverage = {
  columns: [
    "needs-you",
    "monitored",
    "backed-up",
    "restore-tested",
    "documented",
    "image-pinned",
    "log-capped",
  ],
  rows: [shopRow, proxyRow],
  sources: [{ name: "demo", reachable: true, readAt: "2026-12-11T10:00:00.000Z" }],
};

export const shopEntry: CatalogEntryView = {
  name: "shop",
  displayName: "The shop",
  purpose: "Sells things to people.",
  placement: { stack: "docker-example-01/demo-shop" },
  docs: [
    { title: "Runbook", ref: "https://wiki.example.internal/shop" },
    { title: "Design note", ref: "akashic:note-1" },
  ],
  backup: { expected: "subject", subject: "service:shop" },
  notes: "Owned by the example team.",
  dependsOn: [],
  version: 3,
  updatedAt: "2026-12-11T10:00:00.000Z",
  updatedBy: "operator@example.internal",
  sourceId: "entry-1",
};
