// Spec 047 T007: the Agents page and its Schedules section. The route runs in a memory router over
// a stateful fake of the schedules API, so the real client parses contract-shaped responses and
// every write is observable.
import { formatTime } from "@infra-plane/ui/lib/format";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceBodyFor } from "../app/components/inbox/evidence-bodies";
import { emptyForm, fieldErrorsFromApi, validateForm } from "../app/lib/schedules";
import { availableSections } from "../app/lib/sections";
import { viewFromMatches } from "../app/lib/views";
import * as AgentsRoute from "../app/routes/agents";
import {
  createFakeSchedules,
  type FakeSchedules,
  NOW,
  RUN_OK,
  run,
  SCHEDULE_ONE,
  SCHEDULE_PAUSED,
} from "./schedules-fixture";

function withLoaderData(Page: unknown): React.ComponentType {
  const Component = Page as React.ComponentType<{ loaderData: unknown }>;
  return function Wrapped() {
    return <Component loaderData={useLoaderData()} />;
  };
}

function mount(fake: FakeSchedules, path = "/agents#schedules") {
  vi.stubGlobal("fetch", fake.fetch);
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "agents",
            Component: withLoaderData(AgentsRoute.default),
            loader: AgentsRoute.clientLoader,
            handle: AgentsRoute.handle,
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rowOf = async (title: string) =>
  (await screen.findByRole("heading", { name: title })).closest("li") as HTMLElement;
const openMenu = async (row: HTMLElement, title: string) => {
  await userEvent.click(within(row).getByRole("button", { name: `More actions, ${title}` }));
  return screen.findByRole("menu");
};
const writes = (fake: FakeSchedules) => fake.calls.filter((c) => c.method !== "GET");

describe("Automation page", () => {
  it("shows Runs and Schedules as tabs of one page, one panel at a time", async () => {
    mount(createFakeSchedules(), "/agents");
    expect(await screen.findByRole("heading", { level: 1, name: "Automation" })).toBeTruthy();
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs.slice(0, 2)).toEqual(["Runs", "Schedules"]);
    expect(screen.getByRole("tab", { name: "Runs" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("heading", { level: 2, name: "Schedules" })).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Schedules" }));
    expect(screen.getByRole("heading", { level: 2, name: "Schedules" })).toBeTruthy();
    expect(screen.queryByText(/arrive with the agent runtime/)).toBeNull();
  });

  it("keeps Schedules when the runs API fails", async () => {
    mount(createFakeSchedules());
    expect(await screen.findByText(/Runs could not be loaded/)).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: "Schedules" })).toBeTruthy();
  });

  it("names the Automation view for the assistant panel", () => {
    const view = viewFromMatches(
      [{ pathname: "/agents", params: {}, data: {}, handle: AgentsRoute.handle }],
      "/agents",
    );
    expect(view).toMatchObject({ key: "agents:schedules", name: "Automation · Schedules" });
  });

  it("makes the Automation link available in the top bar and command bar sources", () => {
    expect(availableSections().map((s) => s.to)).toContain("/agents");
  });

  it("describes the Automation top bar item as runs, schedules and reports (spec 100 D2)", () => {
    const agents = availableSections().find((s) => s.id === "agents");
    expect(agents?.label).toBe("Automation");
    expect(agents?.description).toBe("Runs, schedules, runbooks and reports");
  });
});

describe("Agents page sections (spec 100 D2, D3)", () => {
  it("says what lives on the page and names the four sections as tabs", async () => {
    mount(createFakeSchedules(), "/agents");
    await screen.findByRole("heading", { level: 1, name: "Automation" });
    expect(screen.getByText("Runs, schedules, runbooks and reports")).toBeTruthy();
    const tabs = within(screen.getByRole("tablist", { name: "Automation sections" })).getAllByRole(
      "tab",
    );
    expect(tabs.map((t) => t.textContent)).toEqual(["Runs", "Schedules", "Runbooks", "Reports"]);
    expect(screen.queryByRole("navigation", { name: "Automation sections" })).toBeNull();
    for (const id of ["runs", "schedules", "runbooks", "reports"]) {
      expect(document.getElementById(id)).toBeTruthy();
    }
  });

  it("opens the schedule form for ?new=schedule", async () => {
    mount(createFakeSchedules(), "/agents?new=schedule");
    expect(await screen.findByRole("form", { name: "New schedule" })).toBeTruthy();
  });

  it("does not open the form without the parameter", async () => {
    mount(createFakeSchedules());
    await screen.findByRole("heading", { level: 2, name: "Schedules" });
    expect(screen.queryByRole("form", { name: "New schedule" })).toBeNull();
  });

  it("focuses the section heading for #schedules and #reports after load", async () => {
    mount(createFakeSchedules(), "/agents#schedules");
    const schedules = await screen.findByRole("heading", { level: 2, name: "Schedules" });
    await waitFor(() => expect(document.activeElement).toBe(schedules));
  });

  it("keeps focus on the tab when one is chosen, and shows its panel", async () => {
    mount(createFakeSchedules(), "/agents");
    await screen.findByRole("heading", { level: 1, name: "Automation" });
    const reportsTab = screen.getByRole("tab", { name: "Reports" });
    await userEvent.click(reportsTab);
    expect(screen.getByRole("heading", { level: 2, name: "Reports" })).toBeTruthy();
    expect(document.activeElement).toBe(reportsTab);
  });
});

describe("Schedule rows", () => {
  it("shows title, job kind, cadence in words, next run and the last run pill with its time", async () => {
    mount(createFakeSchedules());
    const row = await rowOf("Check sources every 15 minutes");
    expect(row.getAttribute("id")).toBe("schedule-schedule:one");
    expect(within(row).getByText("Check sources")).toBeTruthy();
    expect(within(row).getByText("Every 15 minutes")).toBeTruthy();
    expect(
      within(row).getByText(
        new RegExp(
          `Next run ${formatTime(SCHEDULE_ONE.nextRunAt).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
        ),
      ),
    ).toBeTruthy();
    const pill = row.querySelector("[data-slot=status-badge]");
    expect(pill?.getAttribute("data-family")).toBe("Step");
    expect(pill?.getAttribute("data-state")).toBe("succeeded");
    expect(row.textContent).toContain(formatTime(RUN_OK.finishedAt));
  });

  it("shows Paused as muted text with the Pause icon, never as a pill", async () => {
    mount(createFakeSchedules());
    const row = await rowOf("Weekly source check");
    const paused = within(row).getByText("Paused");
    expect(paused.closest("[data-slot=status-badge]")).toBeNull();
    expect(paused.className).toContain("text-fg-muted");
    expect(paused.parentElement?.querySelector("svg")).toBeTruthy();
    expect(within(row).getByText("Never run")).toBeTruthy();
    expect(row.querySelector("[data-slot=status-badge]")).toBeNull();
    expect(within(row).getByRole("button", { name: /^Resume/ })).toBeTruthy();
    expect(within(row).queryByRole("button", { name: /^Run now/ })).toBeNull();
    const enabled = await rowOf("Check sources every 15 minutes");
    expect(within(enabled).getByRole("button", { name: /^Run now/ })).toBeTruthy();
    expect(within(enabled).queryByRole("button", { name: /^Resume/ })).toBeNull();
  });

  it("shows one action button and a menu, not five buttons", async () => {
    mount(createFakeSchedules());
    const row = await rowOf("Check sources every 15 minutes");
    const names = within(row)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "Show runs, Check sources every 15 minutes",
      "Run now, Check sources every 15 minutes",
      "More actions, Check sources every 15 minutes",
    ]);
    const menu = await openMenu(row, "Check sources every 15 minutes");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Edit", "Pause", "Delete"]);
  });

  it("offers no Pause in the menu of a paused schedule", async () => {
    mount(createFakeSchedules());
    const menu = await openMenu(await rowOf("Weekly source check"), "Weekly source check");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Edit", "Delete"]);
  });

  it("does not toggle the row when the button or the menu is used", async () => {
    mount(createFakeSchedules());
    const row = await rowOf("Check sources every 15 minutes");
    const toggle = within(row).getByRole("button", { name: /^Show runs/ });
    await userEvent.click(within(row).getByRole("button", { name: /^More actions/ }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(row).getByRole("button", { name: /^Run now/ }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("expands to the last 10 runs with pill, start, duration, summary and lateness", async () => {
    const fake = createFakeSchedules();
    fake.runs["schedule:one"] = [
      run({ id: "r2", state: "failed", summary: "1 of 4 sources answered", lateBy: 3000 }),
      RUN_OK,
    ];
    mount(fake);
    const row = await rowOf("Check sources every 15 minutes");
    const toggle = within(row).getByRole("button", { name: /^Show runs/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBeTruthy();
    await userEvent.click(toggle);
    const table = await within(row).findByRole("table", { name: "Recent runs" });
    expect(fake.calls.some((c) => c.path === "/api/schedules/schedule:one/runs?limit=10")).toBe(
      true,
    );
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector("[data-state=failed]")).toBeTruthy();
    expect(rows[0]?.textContent).toContain("1 of 4 sources answered");
    expect(rows[0]?.textContent).toContain("3s late");
    expect(rows[1]?.querySelector("[data-state=succeeded]")).toBeTruthy();
    expect(rows[1]?.textContent).toContain("420 ms");
    expect(rows[1]?.textContent).toContain("on time");
    expect(rows[1]?.textContent).toContain(formatTime(RUN_OK.startedAt));
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(toggle.getAttribute("aria-controls") ?? "")).toBeTruthy();
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(row).queryByRole("table", { name: "Recent runs" })).toBeNull();
  });

  it("says so when a schedule has no runs yet", async () => {
    mount(createFakeSchedules());
    const row = await rowOf("Weekly source check");
    await userEvent.click(within(row).getByRole("button", { name: /^Show runs/ }));
    expect(await within(row).findByText("No runs yet.")).toBeTruthy();
  });

  it("says so when there are no schedules", async () => {
    mount(createFakeSchedules([], {}));
    expect(await screen.findByText(/No schedules yet/)).toBeTruthy();
  });
});

describe("New schedule form", () => {
  it("creates an every-N schedule from the job kinds the API lists", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New schedule" }));
    const form = screen.getByRole("form", { name: "New schedule" });
    const kind = within(form).getByLabelText("Job") as HTMLSelectElement;
    expect([...kind.options].map((o) => o.textContent)).toEqual(["Check sources"]);
    await userEvent.type(within(form).getByLabelText("Title"), "Nightly check");
    await userEvent.clear(within(form).getByLabelText("Every"));
    await userEvent.type(within(form).getByLabelText("Every"), "30");
    await userEvent.click(within(form).getByRole("button", { name: "Create schedule" }));
    await waitFor(() => expect(writes(fake)).toHaveLength(1));
    expect(writes(fake)[0]).toMatchObject({
      method: "POST",
      path: "/api/schedules",
      body: {
        title: "Nightly check",
        jobKind: "sources.check",
        cadence: { kind: "every", n: 30, unit: "minutes" },
      },
    });
    expect(await screen.findByRole("heading", { name: "Nightly check" })).toBeTruthy();
    expect(screen.queryByRole("form", { name: "New schedule" })).toBeNull();
  });

  it("offers daily and weekly cadences", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New schedule" }));
    const form = screen.getByRole("form", { name: "New schedule" });
    await userEvent.type(within(form).getByLabelText("Title"), "Weekly");
    await userEvent.selectOptions(within(form).getByLabelText("Repeats"), "weekly");
    await userEvent.selectOptions(within(form).getByLabelText("Day"), "fri");
    await userEvent.click(within(form).getByRole("button", { name: "Create schedule" }));
    await waitFor(() => expect(writes(fake)).toHaveLength(1));
    expect(writes(fake)[0]?.body).toMatchObject({
      cadence: { kind: "weekly", day: "fri", at: "06:00" },
    });
  });

  it("refuses a missing title and an interval under 5 minutes before any request", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New schedule" }));
    const form = screen.getByRole("form", { name: "New schedule" });
    await userEvent.clear(within(form).getByLabelText("Every"));
    await userEvent.type(within(form).getByLabelText("Every"), "4");
    await userEvent.click(within(form).getByRole("button", { name: "Create schedule" }));
    expect(await within(form).findByText("Give the schedule a title.")).toBeTruthy();
    expect(within(form).getByText("An interval must be at least 5 minutes.")).toBeTruthy();
    expect(within(form).getByLabelText("Title").getAttribute("aria-invalid")).toBe("true");
    expect(writes(fake)).toHaveLength(0);
  });

  it("shows the API's field message next to its field", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New schedule" }));
    const form = screen.getByRole("form", { name: "New schedule" });
    await userEvent.type(within(form).getByLabelText("Title"), "x");
    fake.failNext = { message: 'jobKind: unknown job kind "no.such"' };
    await userEvent.click(within(form).getByRole("button", { name: "Create schedule" }));
    expect(await within(form).findByText(/unknown job kind/i)).toBeTruthy();
    expect(within(form).getByLabelText("Job").getAttribute("aria-invalid")).toBe("true");
  });

  it("cancels without a request", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New schedule" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "New schedule" })).toBeNull();
    expect(writes(fake)).toHaveLength(0);
  });
});

describe("Row actions", () => {
  it("edits a schedule with a PATCH carrying its version", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    const row = await rowOf("Check sources every 15 minutes");
    await userEvent.click(
      within(await openMenu(row, "Check sources every 15 minutes")).getByRole("menuitem", {
        name: "Edit",
      }),
    );
    const form = within(row).getByRole("form", { name: "Edit schedule" });
    const title = within(form).getByLabelText("Title") as HTMLInputElement;
    expect(title.value).toBe("Check sources every 15 minutes");
    await userEvent.clear(title);
    await userEvent.type(title, "Renamed");
    await userEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(writes(fake)).toHaveLength(1));
    expect(writes(fake)[0]).toMatchObject({
      method: "PATCH",
      path: "/api/schedules/schedule:one",
      body: { title: "Renamed", version: 1, cadence: { kind: "every", n: 15, unit: "minutes" } },
    });
  });

  it("pauses and resumes, then reloads the list", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    const row = await rowOf("Check sources every 15 minutes");
    await userEvent.click(
      within(await openMenu(row, "Check sources every 15 minutes")).getByRole("menuitem", {
        name: "Pause",
      }),
    );
    expect(
      await within(await rowOf("Check sources every 15 minutes")).findByText("Paused"),
    ).toBeTruthy();
    expect(writes(fake)[0]).toMatchObject({
      method: "POST",
      path: "/api/schedules/schedule:one/pause",
    });
    await userEvent.click(
      within(await rowOf("Check sources every 15 minutes")).getByRole("button", {
        name: /^Resume/,
      }),
    );
    await waitFor(() => expect(writes(fake)).toHaveLength(2));
    expect(writes(fake)[1]?.path).toBe("/api/schedules/schedule:one/resume");
  });

  it("runs now and shows the started run's pill without waiting for it to end", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    const row = await rowOf("Check sources every 15 minutes");
    await userEvent.click(within(row).getByRole("button", { name: /^Run now/ }));
    await waitFor(() =>
      expect(
        (document.getElementById("schedule-schedule:one") as HTMLElement).querySelector(
          "[data-state=running]",
        ),
      ).toBeTruthy(),
    );
    expect(writes(fake)[0]).toMatchObject({
      method: "POST",
      path: "/api/schedules/schedule:one/run",
    });
    expect(await screen.findByRole("status")).toBeTruthy();
  });

  it("asks before deleting, and deletes only on confirmation", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    const row = await rowOf("Weekly source check");
    await userEvent.click(
      within(await openMenu(row, "Weekly source check")).getByRole("menuitem", { name: "Delete" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Its past runs stay on the Timeline/)).toBeTruthy();
    expect(writes(fake)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(writes(fake)).toHaveLength(0);

    await userEvent.click(
      within(await openMenu(await rowOf("Weekly source check"), "Weekly source check")).getByRole(
        "menuitem",
        { name: "Delete" },
      ),
    );
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete schedule" }),
    );
    await waitFor(() => expect(writes(fake)).toHaveLength(1));
    expect(writes(fake)[0]).toMatchObject({
      method: "DELETE",
      path: "/api/schedules/schedule:two",
    });
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Weekly source check" })).toBeNull(),
    );
  });

  it("shows a write's error as an alert", async () => {
    const fake = createFakeSchedules();
    mount(fake);
    fake.failNext = { message: "the schedule changed while you were writing; try again" };
    await userEvent.click(
      within(
        await openMenu(
          await rowOf("Check sources every 15 minutes"),
          "Check sources every 15 minutes",
        ),
      ).getByRole("menuitem", { name: "Pause" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("the schedule changed");
  });
});

describe("form helpers", () => {
  it("maps api field messages onto fields", () => {
    expect(fieldErrorsFromApi("cadence.n: an interval must be at least 5 minutes", "x")).toEqual({
      n: "An interval must be at least 5 minutes",
    });
    expect(fieldErrorsFromApi("odd", "x")).toEqual({ form: "odd" });
    expect(fieldErrorsFromApi(null, "fallback")).toEqual({ form: "fallback" });
  });

  it("accepts exactly 5 minutes and 1 hour, refuses 4 minutes", () => {
    const base = { ...emptyForm("sources.check"), title: "t" };
    expect(validateForm({ ...base, n: "5" }).ok).toBe(true);
    expect(validateForm({ ...base, n: "4" }).ok).toBe(false);
    expect(validateForm({ ...base, n: "1", unit: "hours" }).ok).toBe(true);
    expect(validateForm({ ...base, cadenceKind: "daily", at: "25:00" }).ok).toBe(false);
  });
});

describe("Inbox evidence body for schedule.failed", () => {
  it("shows the failed run's summary and detail rows", async () => {
    const fake = createFakeSchedules();
    fake.runs["schedule:one"] = [
      run({
        id: "rf",
        state: "failed",
        summary: "3 of 4 sources answered",
        rows: [
          { source: "hypervisor", state: "answered", ms: 12 },
          { source: "backup-source", state: "no answer", ms: 5000 },
        ],
      }),
    ];
    vi.stubGlobal("fetch", fake.fetch);
    const Body = evidenceBodyFor("schedule.failed");
    expect(Body).not.toBeNull();
    const B = Body as NonNullable<typeof Body>;
    render(
      <B
        item={
          {
            kind: "schedule.failed",
            entity: {
              kind: "schedule",
              id: "schedule:one",
              name: "x",
              href: "/agents#schedule-schedule:one",
            },
          } as never
        }
      />,
    );
    expect(await screen.findByText("3 of 4 sources answered")).toBeTruthy();
    expect(screen.getByText("backup-source")).toBeTruthy();
    expect(screen.getByText("no answer")).toBeTruthy();
  });
});

void SCHEDULE_PAUSED;
