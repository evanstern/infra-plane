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
import { DrillLeftoverBody } from "../app/components/inbox/drill-leftover-body";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";

vi.mock("../app/lib/use-now", () => ({ useNowMs: () => Date.parse("2026-12-11T12:00:00Z") }));

const getDrills = vi.fn();
const createDrillPlan = vi.fn();
const createDrillCleanupPlan = vi.fn();
const createServiceDrillPlan = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getDrills: (...args: unknown[]) => getDrills(...args),
  createDrillPlan: (...args: unknown[]) => createDrillPlan(...args),
  createDrillCleanupPlan: (...args: unknown[]) => createDrillCleanupPlan(...args),
  createServiceDrillPlan: (...args: unknown[]) => createServiceDrillPlan(...args),
}));

beforeEach(() => {
  getDrills.mockReset();
  getDrills.mockResolvedValue(response());
  createDrillPlan.mockReset();
  createDrillCleanupPlan.mockReset();
  createServiceDrillPlan.mockReset();
});
afterEach(cleanup);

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

/** The Backups view for a subject; the drills read is mocked. */
function DrillsTab({ subject }: { subject: string }) {
  const base = backupSubjects[2];
  const isService = subject.startsWith("service:");
  const subj = isService
    ? { ...base?.subject, key: subject, kind: "service", name: subject.slice(8) }
    : base?.subject;
  const detail = {
    subject: subj,
    state: { ...base, subject: subj },
    recent: backupRecent,
    proofs: [],
  };
  return (
    <BackupSubjectView
      loaderData={{ key: subject, detail: detail as never, canBackUp: false }}
      embedded
    />
  );
}

/** The drills part of the view: its checks and latest drill. */
const section = async () => {
  return waitFor(() => {
    const el = document.getElementById("drills");
    if (!el) throw new Error("no drills part yet");
    return el;
  });
};

describe("Drills section", () => {
  it("shows the latest drill with a passed pill, when it ran, and a link to its plan", async () => {
    getDrills.mockResolvedValue(response());
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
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
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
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
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    const s = await section();
    expect(within(s).getByText("/etc/hostname")).toBeTruthy();
    expect(within(s).getByText("/srv/data.db")).toBeTruthy();
    cleanup();

    getDrills.mockResolvedValue(response());
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    expect(await screen.findByText(/boot and guest agent only/i)).toBeTruthy();
  });

  it("lists each declared in-guest check with kind, summary, login and advisory", async () => {
    getDrills.mockResolvedValue(
      response({
        declared: [
          {
            subject: "vm:9001",
            bootTimeoutSec: 60,
            files: [],
            checks: [
              {
                kind: "database",
                summary: "postgres shop: select count(*) from orders",
                login: "as local user postgres",
                required: true,
              },
              {
                kind: "http",
                summary: "GET http://localhost:8080/health, expect 200",
                login: null,
                required: true,
              },
              {
                kind: "command",
                summary: "run systemctl is-active backup-agent",
                login: "with secret SVC_TOKEN",
                required: false,
              },
            ],
          },
        ],
      }),
    );
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    const s = await section();
    expect(within(s).queryByText(/boot and guest agent only/i)).toBeNull();
    const items = within(within(s).getByRole("list", { name: "Declared checks" })).getAllByRole(
      "listitem",
    );
    expect(items).toHaveLength(4);
    expect(items[1]?.textContent).toContain("database");
    expect(items[1]?.textContent).toContain("postgres shop: select count(*) from orders");
    expect(items[1]?.textContent).toContain("as local user postgres");
    expect(items[1]?.textContent).not.toContain("advisory");
    expect(items[2]?.textContent).toContain("http");
    expect(items[3]?.textContent).toContain("with secret SVC_TOKEN");
    expect(items[3]?.textContent).toContain("advisory");
  });

  it("lists the latest drill's check results with status and detail", async () => {
    getDrills.mockResolvedValue(
      response({
        drills: [
          drill({
            checks: [
              {
                name: "database postgres",
                kind: "database",
                status: "passed",
                required: true,
                detail: "1 row, first cell 42",
              },
              {
                name: "command systemctl",
                kind: "command",
                status: "failed",
                required: false,
                detail: "exit 3, expected 0",
              },
            ],
            failedChecks: ["command systemctl"],
          }),
        ],
      }),
    );
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    const s = await section();
    const rows = within(within(s).getByRole("list", { name: "Latest drill checks" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("database postgres");
    expect(rows[0]?.textContent).toContain("passed");
    expect(rows[0]?.textContent).toContain("1 row, first cell 42");
    expect(rows[1]?.textContent).toContain("failed");
    expect(rows[1]?.textContent).toContain("advisory");
    expect(rows[1]?.textContent).toContain("exit 3, expected 0");
  });

  it("shows an empty state when nothing has run, and still offers Run a restore drill", async () => {
    getDrills.mockResolvedValue(response({ drills: [] }));
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    const s = await section();
    expect(within(s).getByText(/No drill has run for this VM yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run a restore drill" })).toBeTruthy();
  });

  it("points to the docs when drills are not configured, with no button", async () => {
    getDrills.mockResolvedValue(response({ configured: false, drills: [] }));
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    const s = await section();
    expect(within(s).getByText(/docs\/restore-drills\.md/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run a restore drill" })).toBeNull();
  });

  it("shows nothing when the read fails", async () => {
    getDrills.mockImplementation(() => Promise.reject(new Error("boom")));
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    await waitFor(() => expect(getDrills).toHaveBeenCalled());
    expect(document.getElementById("drills")).toBeNull();
  });

  it("links to Automation to add a Propose restore drills schedule", async () => {
    getDrills.mockResolvedValue(response());
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    const s = await section();
    expect(within(s).getByText(/Propose restore drills/)).toBeTruthy();
    expect(within(s).getByRole("link", { name: "Automation" }).getAttribute("href")).toBe(
      "/agents",
    );
  });

  it("Run a restore drill creates a drill.run plan for the VM and lands on the plan page", async () => {
    getDrills.mockResolvedValue(response());
    createDrillPlan.mockResolvedValue({ id: "urn:example:plan:new" });
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    await section();
    await userEvent.click(screen.getByRole("button", { name: "Run a restore drill" }));
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe("/plans/urn%3Aexample%3Aplan%3Anew"),
    );
    expect(createDrillPlan).toHaveBeenCalledWith(9001, "tok");
  });

  it("shows the error when the plan cannot be created", async () => {
    getDrills.mockResolvedValue(response());
    createDrillPlan.mockImplementation(() => Promise.reject(new Error("No drill pool")));
    renderAt(<DrillsTab subject="vm:9001" />, "/x");
    await section();
    await userEvent.click(screen.getByRole("button", { name: "Run a restore drill" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No drill pool");
  });

  it("?plan=drill.run plans the drill once on arrival", async () => {
    getDrills.mockResolvedValue(response());
    createDrillPlan.mockResolvedValue({ id: "p9" });
    renderAt(<DrillsTab subject="vm:9001" />, "/x?plan=drill.run");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/p9"));
    expect(createDrillPlan).toHaveBeenCalledTimes(1);
  });

  it("does not plan on arrival when drills are not configured", async () => {
    getDrills.mockResolvedValue(response({ configured: false, drills: [] }));
    renderAt(<DrillsTab subject="vm:9001" />, "/x?plan=drill.run");
    await section();
    expect(createDrillPlan).not.toHaveBeenCalled();
  });
});

describe("Drills section on a service's Backups view (spec 082 D7)", () => {
  const wiki = (over: Partial<DrillsResponse> = {}) =>
    response({
      declared: [
        {
          subject: "service:wiki",
          bootTimeoutSec: 60,
          files: [{ path: "data/db.sqlite" }],
          checks: [{ kind: "command", summary: "run ls data", login: null, required: true }],
        },
      ],
      drills: [drill({ subject: "service:wiki" })],
      ...over,
    });
  const serviceSection = () => renderAt(<DrillsTab subject="service:wiki" />, "/x");

  it("reads the service's drills and lists unpack first, then its files and commands", async () => {
    getDrills.mockResolvedValue(wiki());
    serviceSection();
    const s = await section();
    expect(getDrills).toHaveBeenCalledWith("service:wiki");
    const items = within(within(s).getByRole("list", { name: "Declared checks" })).getAllByRole(
      "listitem",
    );
    expect(items.map((i) => i.textContent)).toEqual([
      "unpack the archive into the scratch folder",
      "File data/db.sqlite",
      "command run ls data",
    ]);
    expect(within(s).queryByText(/boot and guest agent/i)).toBeNull();
  });

  it("lists unpack alone when nothing else is declared, and words the empty state for a service", async () => {
    getDrills.mockResolvedValue(wiki({ declared: [], drills: [] }));
    serviceSection();
    const s = await section();
    expect(
      within(within(s).getByRole("list", { name: "Declared checks" })).getAllByRole("listitem"),
    ).toHaveLength(1);
    expect(within(s).getByText(/No drill has run for this service yet/)).toBeTruthy();
  });

  it("Run a restore drill creates a drill.run plan for the service subject", async () => {
    getDrills.mockResolvedValue(wiki());
    createServiceDrillPlan.mockResolvedValue({ id: "urn:example:plan:svc" });
    serviceSection();
    await section();
    await userEvent.click(screen.getByRole("button", { name: "Run a restore drill" }));
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe("/plans/urn%3Aexample%3Aplan%3Asvc"),
    );
    expect(createServiceDrillPlan).toHaveBeenCalledWith("service:wiki", "tok");
    expect(createDrillPlan).not.toHaveBeenCalled();
  });

  it("?plan=drill.run plans the service drill once on arrival (the inbox action)", async () => {
    getDrills.mockResolvedValue(wiki());
    createServiceDrillPlan.mockResolvedValue({ id: "s9" });
    renderAt(<DrillsTab subject="service:wiki" />, "/x?plan=drill.run");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/plans/s9"));
    expect(createServiceDrillPlan).toHaveBeenCalledTimes(1);
  });

  it("shows the drill's unpack result among the latest checks", async () => {
    getDrills.mockResolvedValue(
      wiki({
        drills: [
          drill({
            subject: "service:wiki",
            checks: [
              {
                name: "unpack",
                kind: "unpack",
                status: "passed",
                required: true,
                detail: "tar.gz, 2 entries",
              },
            ],
          }),
        ],
      }),
    );
    serviceSection();
    const s = await section();
    const rows = within(within(s).getByRole("list", { name: "Latest drill checks" })).getAllByRole(
      "listitem",
    );
    expect(rows[0]?.textContent).toContain("unpack: passed");
    expect(rows[0]?.textContent).toContain("tar.gz, 2 entries");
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

  it("lists each check of a drill proof with its result, and the detail behind them", async () => {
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
      checks:
        "boot: passed\ndatabase postgres: passed\nhttp http://localhost:8080/health: passed\ncommand systemctl: failed (advisory)",
      outcome: "passed",
      evidence:
        "database postgres: 1 row, first cell 42\nhttp http://localhost:8080/health: status 200\ncommand systemctl: exit 3, expected 0",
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
    const list = await screen.findByRole("list", { name: "Proof checks" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "boot: passed",
      "database postgres: passed",
      "http http://localhost:8080/health: passed",
      "command systemctl: failed (advisory)",
    ]);
    expect(screen.getByText(/command systemctl: exit 3, expected 0/)).toBeTruthy();
    expect(screen.getByText(/database postgres: 1 row, first cell 42/)).toBeTruthy();
  });
});
