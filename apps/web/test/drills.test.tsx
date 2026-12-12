// Spec 049 T005: the Drills section of the VM Backups tab, the "by drill" link in the proof list,
// the drill.leftover evidence body, and the two link handlers (?plan=drill.run on the Backups tab,
// /plans?new=drill.cleanup). The api module's drill reads and plan creation are mocked.
import type { DrillsResponse, DrillView } from "@infra-plane/contracts";
import { backupRecent, backupSubjects } from "@infra-plane/ui/lib/fixtures";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupSubjectView } from "../app/components/backup-subject";
import { useDrillCleanupLink } from "../app/components/backups/drill-links";
import { DrillsSection } from "../app/components/backups/drills-section";
import { DrillLeftoverBody } from "../app/components/inbox/drill-leftover-body";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";

const getDrills = vi.fn();
const createDrillPlan = vi.fn();
const createDrillCleanupPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getDrills: (...args: unknown[]) => getDrills(...args),
  createDrillPlan: (...args: unknown[]) => createDrillPlan(...args),
  createDrillCleanupPlan: (...args: unknown[]) => createDrillCleanupPlan(...args),
}));

beforeEach(() => {
  getDrills.mockReset();
  createDrillPlan.mockReset();
  createDrillCleanupPlan.mockReset();
});
afterEach(cleanup);

const NOW_MS = Date.parse("2026-12-11T12:00:00Z");

const drill = (over: Partial<DrillView> = {}): DrillView => ({
  planId: "urn:example:plan:d1",
  subject: "vm:9001",
  status: "applied",
  outcome: "succeeded",
  backupId: "backup-1",
  createdAt: "2026-12-11T11:00:00Z",
  endedAt: "2026-12-11T11:05:00Z",
  proof: { id: "proof-1", outcome: "passed", performedAt: "2026-12-11T11:04:00Z" },
  checks: [],
  failedChecks: [],
  teardownFailed: false,
  ...over,
});

const response = (over: Partial<DrillsResponse> = {}): DrillsResponse => ({
  configured: true,
  declared: [],
  drills: [drill()],
  leftovers: [],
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
          { path: "plans", element: <Where /> },
          { path: "plans/:id", element: <Where /> },
          { path: "agents", element: <Where /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

const section = () => screen.findByRole("region", { name: "Drills" });

describe("Drills section", () => {
  it("shows the latest drill with a passed pill, when it ran, and a link to its plan", async () => {
    getDrills.mockResolvedValue(response());
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    expect(s.id).toBe("drills");
    expect(getDrills).toHaveBeenCalledWith("vm:9001");
    const pill = s.querySelector('[data-family="Restore proof"]');
    expect(pill?.getAttribute("data-state")).toBe("passed");
    expect(within(s).getByText(/55m ago/)).toBeTruthy();
    expect(within(s).getByRole("link", { name: "Open the drill plan" }).getAttribute("href")).toBe(
      "/plans/urn%3Aexample%3Aplan%3Ad1",
    );
  });

  it("shows a failed pill and the failed checks", async () => {
    getDrills.mockResolvedValue(
      response({
        drills: [
          drill({
            proof: { id: "p2", outcome: "failed", performedAt: "2026-12-11T11:04:00Z" },
            failedChecks: ["agent", "file /etc/hostname"],
          }),
        ],
      }),
    );
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    expect(s.querySelector('[data-family="Restore proof"]')?.getAttribute("data-state")).toBe(
      "failed",
    );
    expect(within(s).getByText(/agent, file \/etc\/hostname/)).toBeTruthy();
  });

  it("lists the declared checks, or says boot and guest agent only", async () => {
    getDrills.mockResolvedValue(
      response({
        declared: [
          {
            subject: "vm:9001",
            bootTimeoutSec: 120,
            files: [{ path: "/etc/hostname" }, { path: "/srv/data.db", sha256: "a".repeat(64) }],
            checks: [],
          },
        ],
      }),
    );
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    expect(within(s).getByText("/etc/hostname")).toBeTruthy();
    expect(within(s).getByText("/srv/data.db")).toBeTruthy();
    cleanup();

    getDrills.mockResolvedValue(response());
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    expect(await screen.findByText(/boot and guest agent only/i)).toBeTruthy();
  });

  it("shows an empty state when nothing has run, and still offers Plan a drill", async () => {
    getDrills.mockResolvedValue(response({ drills: [] }));
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    expect(within(s).getByText(/No drill has run for this VM yet/)).toBeTruthy();
    expect(within(s).getByRole("button", { name: "Plan a drill" })).toBeTruthy();
  });

  it("points to the docs when drills are not configured, with no button", async () => {
    getDrills.mockResolvedValue(response({ configured: false, drills: [] }));
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    expect(within(s).getByText(/docs\/restore-drills\.md/)).toBeTruthy();
    expect(within(s).queryByRole("button", { name: "Plan a drill" })).toBeNull();
  });

  it("shows nothing when the read fails", async () => {
    getDrills.mockImplementation(() => Promise.reject(new Error("boom")));
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    await waitFor(() => expect(getDrills).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Drills" })).toBeNull();
  });

  it("links to Agents to add a Propose restore drills schedule", async () => {
    getDrills.mockResolvedValue(response());
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    expect(within(s).getByText(/Propose restore drills/)).toBeTruthy();
    expect(within(s).getByRole("link", { name: "Agents" }).getAttribute("href")).toBe("/agents");
  });

  it("Plan a drill creates a drill.run plan for the VM and lands on the plan page", async () => {
    getDrills.mockResolvedValue(response());
    createDrillPlan.mockResolvedValue({ id: "urn:example:plan:new" });
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Plan a drill" }));
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe("/plans/urn%3Aexample%3Aplan%3Anew"),
    );
    expect(createDrillPlan).toHaveBeenCalledWith(9001, "tok");
  });

  it("shows the error when the plan cannot be created", async () => {
    getDrills.mockResolvedValue(response());
    createDrillPlan.mockImplementation(() => Promise.reject(new Error("No drill pool")));
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x");
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Plan a drill" }));
    expect((await within(s).findByRole("alert")).textContent).toContain("No drill pool");
  });

  it("?plan=drill.run plans the drill once on arrival", async () => {
    getDrills.mockResolvedValue(response());
    createDrillPlan.mockResolvedValue({ id: "p9" });
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x?plan=drill.run");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/p9"));
    expect(createDrillPlan).toHaveBeenCalledTimes(1);
  });

  it("does not plan on arrival when drills are not configured", async () => {
    getDrills.mockResolvedValue(response({ configured: false, drills: [] }));
    renderAt(<DrillsSection subject="vm:9001" vmid={9001} nowMs={NOW_MS} />, "/x?plan=drill.run");
    await section();
    expect(createDrillPlan).not.toHaveBeenCalled();
  });
});

function CleanupProbe() {
  const { error } = useDrillCleanupLink();
  return error ? <p role="alert">{error}</p> : <p>idle</p>;
}

describe("/plans?new=drill.cleanup", () => {
  it("creates a drill.cleanup plan for the target and lands on its page", async () => {
    createDrillCleanupPlan.mockResolvedValue({ id: "c1" });
    renderAt(<CleanupProbe />, "/x?new=drill.cleanup&targetId=drill-9901");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/c1"));
    expect(createDrillCleanupPlan).toHaveBeenCalledWith("drill-9901", "tok");
    expect(createDrillCleanupPlan).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the new= parameter, and shows an error when the plan fails", async () => {
    renderAt(<CleanupProbe />, "/x");
    expect(await screen.findByText("idle")).toBeTruthy();
    expect(createDrillCleanupPlan).not.toHaveBeenCalled();
    cleanup();

    createDrillCleanupPlan.mockImplementation(() => Promise.reject(new Error("gone")));
    renderAt(<CleanupProbe />, "/x?new=drill.cleanup&targetId=t");
    expect((await screen.findByRole("alert")).textContent).toContain("gone");
  });
});

describe("drill.leftover evidence body", () => {
  const item = (secondary: { label: string; href: string } | null) =>
    ({
      id: "drill.leftover:drill-9901",
      kind: "drill.leftover",
      entity: { kind: "drill-target", id: "drill-9901", name: "restore-drill-9901", href: "/x" },
      secondary,
    }) as never;

  it("is registered for the kind", () => {
    expect(evidenceBodyFor("drill.leftover")).toBe(DrillLeftoverBody);
  });

  it("names the target, its id and the plan whose teardown failed", async () => {
    renderAt(
      <DrillLeftoverBody
        item={item({ label: "Open the drill plan", href: "/plans/urn%3Aexample%3Aplan%3Ad1" })}
      />,
      "/x",
    );
    expect(await screen.findByText("restore-drill-9901")).toBeTruthy();
    expect(screen.getByText("drill-9901")).toBeTruthy();
    expect(screen.getByRole("link", { name: "The drill plan" }).getAttribute("href")).toBe(
      "/plans/urn%3Aexample%3Aplan%3Ad1",
    );
  });

  it("says no drill is using the target when there is no plan", async () => {
    renderAt(<DrillLeftoverBody item={item(null)} />, "/x");
    expect(await screen.findByText(/no drill is using it/i)).toBeTruthy();
  });
});

describe("proof list", () => {
  it("links 'by drill' to the drill's plan", async () => {
    const state = backupSubjects[2];
    const proof = {
      id: "p",
      version: 1,
      createdAt: "2026-12-07T03:00:00Z",
      subject: "vm:9001",
      backupSourceName: "archive-example-01",
      backupId: "b1",
      backupAt: "2026-12-07T03:00:00Z",
      performedAt: "2026-12-07T04:00:00Z",
      restoredTo: "drill-9901",
      checks: "boot ok",
      outcome: "passed",
      evidence: "",
      author: { kind: "drill", planId: "urn:example:plan:d1" },
    };
    const detail = { subject: state?.subject, state, recent: backupRecent, proofs: [proof] };
    renderAt(
      <BackupSubjectView
        loaderData={{ key: "vm:9001", detail: detail as never, canBackUp: false }}
        embedded
      />,
      "/x",
    );
    expect((await screen.findByRole("link", { name: "by drill" })).getAttribute("href")).toBe(
      "/plans/urn%3Aexample%3Aplan%3Ad1",
    );
  });
});
