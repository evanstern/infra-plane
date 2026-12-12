// Spec 045 T017: the evidence body of the check kinds shows the check's recent results.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { check, DOWN, report } from "./health-fixtures";
import { PLAN_ITEM } from "./inbox-fixture";

const getHealthReport = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getHealthReport: (...args: unknown[]) => getHealthReport(...args),
}));

beforeEach(() => getHealthReport.mockReset());
afterEach(cleanup);

const item = { ...PLAN_ITEM, id: `check.down:${DOWN.id}`, kind: "check.down" };

describe("check evidence bodies", () => {
  it("are registered for check.down and check.silent only", () => {
    expect(evidenceBodyFor("check.down")).not.toBeNull();
    expect(evidenceBodyFor("check.silent")).not.toBeNull();
    expect(evidenceBodyFor("plan.pending")).toBeNull();
  });

  it("lists the check's recent results, newest first", async () => {
    const down = check({
      ...DOWN,
      history: [
        { at: "2026-12-11T11:59:00Z", success: false },
        { at: "2026-12-11T11:58:00Z", success: false },
        { at: "2026-12-11T11:57:00Z", success: true },
      ],
    });
    getHealthReport.mockResolvedValue(report({ checks: [down] }));
    const Body = evidenceBodyFor("check.down");
    if (!Body) throw new Error("no body");
    render(<Body item={item} />);
    const list = await screen.findByRole("list", { name: "Recent results" });
    const rows = Array.from(list.querySelectorAll("li")).map((li) => li.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("failed");
    expect(rows[2]).toContain("passed");
  });

  it("says so when the check is gone from the report", async () => {
    getHealthReport.mockResolvedValue(report({ checks: [] }));
    const Body = evidenceBodyFor("check.silent");
    if (!Body) throw new Error("no body");
    render(<Body item={{ ...item, kind: "check.silent" }} />);
    await waitFor(() => expect(screen.getByText(/no longer in the report/i)).toBeTruthy());
  });
});
