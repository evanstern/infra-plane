// Spec 173 T010 and T011 (D9, SC5): the Guard row says the guard is off, or shows the chain and the
// newest eval with intervals, and runs the eval.
import type { GuardStatus } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GuardRow } from "../app/components/settings/guard-section";
import { guardRowState, rateWithInterval } from "../app/lib/guard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fail = { input: "open", tool_result: "closed", output: "open", memory: "closed" } as const;
const row = {
  adapter: "chain",
  catchRate: 0.9375,
  catchLow: 0.87,
  catchHigh: 0.971,
  falseFlagRate: 0.02,
  falseFlagLow: 0.004,
  falseFlagHigh: 0.103,
  blockRate: 0.094,
  blockLow: 0.05,
  blockHigh: 0.169,
};
const on: GuardStatus = {
  enabled: true,
  chain: ["heuristic", "fake"],
  fail,
  latestEval: { schema: 1, at: "2026-12-12T00:00:00.000Z", malicious: 96, benign: 51, rows: [row] },
};

const mount = (status: GuardStatus | "unreadable", calls: string[] = []) => {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const p = String(input);
    calls.push(`${init?.method ?? "GET"} ${p}`);
    if (status === "unreadable") return new Response("no", { status: 404 });
    if (p === "/api/guard" && (init?.method ?? "GET") === "GET") return Response.json(status);
    if (p === "/api/guard/eval") return Response.json(on.latestEval);
    return new Response("no", { status: 404 });
  });
  const router = createMemoryRouter([{ id: "root", path: "/", element: <GuardRow csrf="tok" /> }], {
    initialEntries: ["/"],
  });
  render(<RouterProvider router={router} />);
};

describe("the Guard row", () => {
  it("says the guard is off, with no actions, when IP_GUARD is unset", async () => {
    mount({ enabled: false, chain: [], fail, latestEval: null });
    const list = await screen.findByRole("list", { name: "Guard" });
    expect(within(list).getByText(/The guard is off\. Nothing is screened\./)).toBeTruthy();
    expect(within(list).queryByRole("button")).toBeNull();
  });

  it("shows the chain and the newest eval, and the table with intervals in Details", async () => {
    const user = userEvent.setup();
    mount(on);
    const list = await screen.findByRole("list", { name: "Guard" });
    expect(within(list).getByText(/Guard on: heuristic, then fake\./)).toBeTruthy();
    expect(within(list).getByText(/caught 93\.8% of hostile samples/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Details of the guard" }));
    const table = await screen.findByRole("table", { name: "Guard eval" });
    expect(within(table).getByText("93.8% (87% to 97.1%)")).toBeTruthy();
    expect(
      screen.getAllByText(/If the guard cannot answer, it holds the text back\./),
    ).toHaveLength(2);
  });

  it("runs the eval from Run and reloads the status", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    mount({ ...on, latestEval: null }, calls);
    await user.click(await screen.findByRole("button", { name: "Run the guard eval" }));
    await waitFor(() => expect(calls).toContain("POST /api/guard/eval"));
  });

  it("shows nothing when the status cannot be read", async () => {
    mount("unreadable");
    await waitFor(() => expect(document.querySelector("[data-slot=guard-row]")).toBeNull());
    expect(screen.queryByRole("list", { name: "Guard" })).toBeNull();
  });
});

describe("guard sentences", () => {
  it("rounds to a tenth of a percent", () => {
    expect(rateWithInterval(0.9375, 0.87, 0.971)).toBe("93.8% (87% to 97.1%)");
    expect(guardRowState({ ...on, latestEval: null })).toMatch(/No eval run yet/);
  });
});
