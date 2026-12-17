// Spec 063 T003: the patch actions on the hygiene section (security and all, not set up, nodes),
// the arrival link the inbox's secondary action uses, and the plan page's patch result with
// "Plan a reboot". The api module's hygiene read and plan creation are mocked.
import type { HostFacts, HygieneEntityView } from "@infra-plane/contracts";
import { planPatch, planPatchDone } from "@infra-plane/ui/lib/fixtures";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HygieneSection } from "../app/components/health/hygiene-section";
import type { PlanDetail } from "../app/lib/api";
import PlanPage from "../app/routes/plans.$id";

const getHygieneEntity = vi.fn();
const createHostPatchPlan = vi.fn();
const createRebootPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getHygieneEntity: (...args: unknown[]) => getHygieneEntity(...args),
  createHostPatchPlan: (...args: unknown[]) => createHostPatchPlan(...args),
  createRebootPlan: (...args: unknown[]) => createRebootPlan(...args),
}));

beforeEach(() => {
  getHygieneEntity.mockReset();
  createHostPatchPlan.mockReset();
  createRebootPlan.mockReset();
});
afterEach(cleanup);

const NOW_MS = Date.parse("2026-12-11T12:00:00Z");

const facts = (updates: { pending: number; security: number }): HostFacts => ({
  entity: "vm:9001",
  collectedAt: "2026-12-11T11:40:00Z",
  os: { family: "debian", version: "12", name: "Debian" },
  packageManager: "apt",
  updates: { ...updates, items: [], truncated: false },
  reboot: { required: false, reason: null },
  accounts: [],
  keys: [],
  unreadable: [],
});

const view = (over: Partial<HygieneEntityView> = {}): HygieneEntityView => ({
  configured: true,
  entity: "vm:9001",
  name: "demo-web",
  state: "security",
  facts: facts({ pending: 5, security: 3 }),
  lastAttempt: { at: "2026-12-11T11:40:00Z", error: null },
  patchable: true,
  ...over,
});

function Where() {
  return <p data-testid="where">{useLocation().pathname + useLocation().search}</p>;
}

function renderAt(ui: React.ReactNode, path: string) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok" }),
        children: [
          { path: "x", element: ui },
          { path: "plans/:id", element: <Where /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

const section = () => screen.findByRole("region", { name: "Host hygiene" });
const renderSection = (entity = "vm:9001", path = "/x") =>
  renderAt(<HygieneSection entity={entity} nowMs={NOW_MS} />, path);

describe("patch actions on the hygiene section", () => {
  it("offers both plans when security updates are pending", async () => {
    getHygieneEntity.mockResolvedValue(view());
    renderSection();
    const s = await section();
    expect(within(s).getByRole("button", { name: "Plan security updates" })).toBeTruthy();
    expect(within(s).getByRole("button", { name: "Plan all updates" })).toBeTruthy();
  });

  it("offers only 'Plan all updates' when no security update is pending", async () => {
    getHygieneEntity.mockResolvedValue(view({ facts: facts({ pending: 4, security: 0 }) }));
    renderSection();
    const s = await section();
    expect(within(s).queryByRole("button", { name: "Plan security updates" })).toBeNull();
    expect(within(s).getByRole("button", { name: "Plan all updates" })).toBeTruthy();
  });

  it("offers nothing when the host is up to date", async () => {
    getHygieneEntity.mockResolvedValue(view({ facts: facts({ pending: 0, security: 0 }) }));
    renderSection();
    const s = await section();
    expect(within(s).queryByRole("button", { name: /Plan .* updates/ })).toBeNull();
  });

  it("says patching is not set up, with a link to the docs, when there is no patch config", async () => {
    getHygieneEntity.mockResolvedValue(view({ patchable: false }));
    renderSection();
    const s = await section();
    expect(within(s).getByText(/Patching is not set up for this host/)).toBeTruthy();
    expect(
      within(s)
        .getByRole("link", { name: /host-hygiene\.md#5-patching/ })
        .getAttribute("href"),
    ).toBe("docs/host-hygiene.md#5-patching");
    expect(within(s).queryByRole("button", { name: /Plan .* updates/ })).toBeNull();
  });

  it("reads a view without the patch field as not set up", async () => {
    const { patchable: _p, ...bare } = view();
    getHygieneEntity.mockResolvedValue(bare);
    renderSection();
    expect(await screen.findByText(/Patching is not set up for this host/)).toBeTruthy();
  });

  it("shows 'Patch nodes by hand' on a node page, with no buttons", async () => {
    getHygieneEntity.mockResolvedValue(view({ entity: "node:pve-example", patchable: true }));
    renderSection("node:pve-example");
    const s = await section();
    expect(within(s).getByText("Patch nodes by hand.")).toBeTruthy();
    expect(within(s).queryByRole("button", { name: /Plan .* updates/ })).toBeNull();
  });

  it("'Plan security updates' creates a host.patch plan and lands on its page", async () => {
    getHygieneEntity.mockResolvedValue(view());
    createHostPatchPlan.mockResolvedValue({ id: "urn:example:plan:p1" });
    renderSection();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Plan security updates" }));
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe("/plans/urn%3Aexample%3Aplan%3Ap1"),
    );
    expect(createHostPatchPlan).toHaveBeenCalledWith(9001, "security", "tok");
  });

  it("'Plan all updates' asks for the all scope", async () => {
    getHygieneEntity.mockResolvedValue(view());
    createHostPatchPlan.mockResolvedValue({ id: "p2" });
    renderSection();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Plan all updates" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/p2"));
    expect(createHostPatchPlan).toHaveBeenCalledWith(9001, "all", "tok");
  });

  it("shows the error when the plan cannot be created", async () => {
    getHygieneEntity.mockResolvedValue(view());
    createHostPatchPlan.mockImplementation(() => Promise.reject(new Error("No security updates")));
    renderSection();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Plan security updates" }));
    expect((await within(s).findByRole("alert")).textContent).toContain("No security updates");
  });

  it("?plan=host.patch&scope=security plans once on arrival", async () => {
    getHygieneEntity.mockResolvedValue(view());
    createHostPatchPlan.mockResolvedValue({ id: "p9" });
    renderSection("vm:9001", "/x?plan=host.patch&scope=security");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/p9"));
    expect(createHostPatchPlan).toHaveBeenCalledTimes(1);
    expect(createHostPatchPlan).toHaveBeenCalledWith(9001, "security", "tok");
  });

  it("does not plan on arrival without patch config, without such updates, or for a bad scope", async () => {
    getHygieneEntity.mockResolvedValue(view({ patchable: false }));
    renderSection("vm:9001", "/x?plan=host.patch&scope=security");
    await section();
    cleanup();
    getHygieneEntity.mockResolvedValue(view({ facts: facts({ pending: 2, security: 0 }) }));
    renderSection("vm:9001", "/x?plan=host.patch&scope=security");
    await section();
    cleanup();
    getHygieneEntity.mockResolvedValue(view());
    renderSection("vm:9001", "/x?plan=host.patch&scope=everything");
    await section();
    expect(createHostPatchPlan).not.toHaveBeenCalled();
  });
});

describe("the plan page of a host.patch plan", () => {
  const renderPlan = (plan: PlanDetail) => {
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok", operator: { displayName: "demo-operator" } }),
          children: [
            {
              index: true,
              element: (
                <PlanPage
                  {...({ loaderData: plan } as unknown as React.ComponentProps<typeof PlanPage>)}
                />
              ),
            },
            { path: "plans/:id", element: <Where /> },
          ],
          HydrateFallback: () => null,
        },
      ],
      { initialEntries: ["/"] },
    );
    return render(<RouterProvider router={router} />);
  };

  beforeEach(() => {
    vi.stubGlobal(
      "EventSource",
      class {
        addEventListener() {}
        close() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the package list while the plan is pending, and no result card", async () => {
    renderPlan(planPatch as unknown as PlanDetail);
    await userEvent.click(await screen.findByRole("tab", { name: "What it touches" }));
    expect(await screen.findByRole("table", { name: "Packages to update" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Patch result" })).toBeNull();
  });

  it("shows the changed count and offers 'Plan a reboot' when a reboot is required", async () => {
    createRebootPlan.mockResolvedValue({ id: "r1" });
    renderPlan(planPatchDone(true) as unknown as PlanDetail);
    const card = (await screen.findByRole("heading", { name: "Patch result" })).closest(
      "[data-slot=patch-outcome]",
    ) as HTMLElement;
    expect(card.textContent).toContain("3 packages changed");
    expect(card.textContent).toContain("Reboot required");
    await userEvent.click(within(card).getByRole("button", { name: "Plan a reboot" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/r1"));
    expect(createRebootPlan).toHaveBeenCalledWith(9001, "tok");
  });

  it("offers no reboot when none is required", async () => {
    renderPlan(planPatchDone(false) as unknown as PlanDetail);
    const card = (await screen.findByRole("heading", { name: "Patch result" })).closest(
      "[data-slot=patch-outcome]",
    ) as HTMLElement;
    expect(card.textContent).toContain("No reboot required");
    expect(within(card).queryByRole("button", { name: "Plan a reboot" })).toBeNull();
  });
});
