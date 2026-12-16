// Spec 063 T003: the plan card of a host.patch plan shows the scope and the package list from
// step 0: the count, up to 200 rows of name, from and to, and "and N more" when truncated.
import type { PlanDetailView } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import {
  PATCH_LIST_LIMIT,
  PlanCard,
  patchOutcomeOf,
  patchPendingOf,
} from "../src/components/ds/plan-card";
import { planPatch, planPatchDone, planReboot } from "../src/lib/fixtures";
import { openTab } from "./open-tab";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const renderCard = (plan: PlanDetailView) =>
  render(
    <MemoryRouter>
      <PlanCard plan={plan} nowMs={NOW} />
    </MemoryRouter>,
  );

describe("PlanCard, host.patch", () => {
  it("shows the scope, the count and a row per package with its to-version", async () => {
    renderCard(planPatch);
    await openTab("What it touches");
    const section = screen.getByRole("heading", { name: "Packages" }).closest("section");
    expect(section?.textContent).toContain("Scope: security");
    expect(section?.textContent).toContain("3 packages");
    const table = within(section as HTMLElement).getByRole("table", { name: "Packages to update" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(table.textContent).toContain("openssl");
    expect(table.textContent).toContain("3.0.15-1");
    expect(section?.textContent).not.toMatch(/and \d+ more/);
  });

  it("shows the from-version once the patch has run", async () => {
    renderCard(planPatchDone(false));
    await openTab("What it touches");
    const table = screen.getByRole("table", { name: "Packages to update" });
    expect(table.textContent).toContain("3.0.11-1");
    expect(table.textContent).toContain("2024a-1");
  });

  it("lists at most 200 rows and says 'and N more' for the rest", async () => {
    const packages = Array.from({ length: 250 }, (_, i) => ({
      name: `pkg-${i}`,
      version: "1.0",
      security: true,
    }));
    const plan = {
      ...planPatch,
      steps: planPatch.steps.map((s, i) =>
        i === 0 ? { ...s, params: { ...s.params, count: 300, packages, truncated: true } } : s,
      ),
    } as PlanDetailView;
    renderCard(plan);
    await openTab("What it touches");
    const table = screen.getByRole("table", { name: "Packages to update" });
    expect(within(table).getAllByRole("row")).toHaveLength(PATCH_LIST_LIMIT + 1);
    expect(screen.getByText("and 100 more")).toBeTruthy();
  });

  it("keeps the package list out of the step line and the result JSON out of the message", async () => {
    renderCard(planPatchDone(true));
    await userEvent.click(screen.getByRole("button", { name: /Install the pending updates/ }));
    const steps = screen.getByRole("list", { name: "Steps" });
    expect(steps.textContent).not.toContain("openssl");
    expect(steps.textContent).toContain("3 packages changed");
    expect(steps.textContent).not.toContain("exitStatus");
  });

  it("reads nothing from other plans", () => {
    expect(patchPendingOf(planReboot)).toBeNull();
    expect(patchOutcomeOf(planReboot)).toBeNull();
    expect(patchOutcomeOf(planPatch)).toBeNull();
    expect(patchOutcomeOf(planPatchDone(true))).toMatchObject({
      changedCount: 3,
      rebootRequired: true,
    });
  });
});
