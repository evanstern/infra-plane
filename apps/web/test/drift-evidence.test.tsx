// Spec 056 D13: the evidence body of drift.detected shows the stack's declared and running images.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { IMAGE_DRIFT } from "./drift-fixtures";
import { PLAN_ITEM } from "./inbox-fixture";

const getStackDrift = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getStackDrift: (...args: unknown[]) => getStackDrift(...args),
}));

beforeEach(() => {
  getStackDrift.mockReset();
});
afterEach(cleanup);

const item = {
  ...PLAN_ITEM,
  id: "drift.detected:docker-example-01/demo-shop",
  kind: "drift.detected",
};

describe("drift evidence body", () => {
  it("is registered for drift.detected", () => {
    expect(evidenceBodyFor("drift.detected")).not.toBeNull();
  });

  it("reads the stack named by the item and lists its units", async () => {
    getStackDrift.mockResolvedValue(IMAGE_DRIFT);
    const Body = evidenceBodyFor("drift.detected");
    if (!Body) throw new Error("no body");
    render(<Body item={item} />);
    const table = await screen.findByRole("table", { name: "Declared vs running" });
    expect(getStackDrift).toHaveBeenCalledWith("docker-example-01", "demo-shop");
    const row = within(table).getByRole("row", { name: /web/ });
    expect(row.textContent).toContain("registry.example.internal/web:1.4");
    expect(row.textContent).toContain("registry.example.internal/web:1.5");
  });

  it("says so when the stack is gone from the report", async () => {
    getStackDrift.mockResolvedValue(null);
    const Body = evidenceBodyFor("drift.detected");
    if (!Body) throw new Error("no body");
    render(<Body item={item} />);
    await waitFor(() => expect(screen.getByText(/no longer in the drift report/i)).toBeTruthy());
  });

  it("says the read failed", async () => {
    getStackDrift.mockImplementation(() => Promise.reject(new Error("boom")));
    const Body = evidenceBodyFor("drift.detected");
    if (!Body) throw new Error("no body");
    render(<Body item={item} />);
    await screen.findByText(/could not be read/i);
  });
});
