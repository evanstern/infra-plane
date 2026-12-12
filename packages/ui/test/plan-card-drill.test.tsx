// Spec 067 T003: the plan card of a drill.run plan lists each check, with how the in-guest ones
// log in (the local user, the secret's name only) and "advisory" where it applies.
import type { PlanDetailView } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PlanCard } from "../src/components/ds/plan-card";
import { drillCheckRowsOf } from "../src/lib/drill-checks";
import { planPatch } from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");

const checks = [
  { kind: "boot" },
  { kind: "agent" },
  { kind: "file", path: "/etc/hostname" },
  {
    kind: "database",
    engine: "postgres",
    database: "shop",
    runAs: "postgres",
    query: "select count(*) from orders",
  },
  {
    kind: "database",
    engine: "mysql",
    database: "app",
    user: "app",
    secret: { env: "MYSQL_PWD", ref: "vault/app" },
    query: "select 1",
  },
  { kind: "http", url: "http://localhost:8080/health", status: 200 },
  { kind: "command", argv: ["systemctl", "is-active", "backup-agent"], required: false },
];

const drillPlan = (): PlanDetailView =>
  ({
    ...planPatch,
    action: "drill.run",
    params: {},
    expectedResult: "A restore proof is recorded.",
    steps: [
      {
        ...(planPatch.steps[0] as PlanDetailView["steps"][number]),
        index: 2,
        kind: "drill.check",
        params: { checks, bootTimeoutSec: 60 },
      },
    ],
  }) as PlanDetailView;

describe("drillCheckRowsOf", () => {
  it("is empty for a plan with no drill.check step", () => {
    expect(drillCheckRowsOf(planPatch.steps)).toEqual([]);
  });
});

describe("PlanCard, drill.run", () => {
  it("lists every check with its login and advisory marker, and never a secret value", () => {
    render(
      <MemoryRouter>
        <PlanCard plan={drillPlan()} nowMs={NOW} />
      </MemoryRouter>,
    );
    const section = screen.getByRole("heading", { name: "Checks" }).closest("section");
    const list = within(section as HTMLElement).getByRole("list", { name: "Drill checks" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(7);
    const text = items.map((i) => i.textContent ?? "");
    expect(text[3]).toContain("database");
    expect(text[3]).toContain("postgres shop: select count(*) from orders");
    expect(text[3]).toContain("as local user postgres");
    expect(text[4]).toContain("with secret MYSQL_PWD");
    expect(text[4]).not.toContain("vault/app");
    expect(text[5]).toContain("GET http://localhost:8080/health, expect 200");
    expect(text[6]).toContain("run systemctl is-active backup-agent");
    expect(text[6]).toContain("advisory");
    expect(text[3]).not.toContain("advisory");
  });

  it("shows no Checks section for a plan that is not a drill", () => {
    render(
      <MemoryRouter>
        <PlanCard plan={planPatch} nowMs={NOW} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("heading", { name: "Checks" })).toBeNull();
  });
});
