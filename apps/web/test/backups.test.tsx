// Spec 030, Phase 5: the Backups page, the subject page and the proof form posting its body.
import { backupRecent, backupState, backupSubjects } from "@infra-plane/ui/lib/fixtures";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import Backups from "../app/routes/estate.reports.backups";
import Subject from "../app/routes/estate.reports.backups.$key";

type Loose = (props: { loaderData: unknown }) => React.ReactNode;
const BackupsPage = Backups as unknown as Loose;
const BackupSubjectPage = Subject as unknown as Loose;

class FakeEventSource {
  static last: FakeEventSource | null = null;
  listeners = new Map<string, (e: MessageEvent<string>) => void>();
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(name: string, fn: (e: MessageEvent<string>) => void) {
    this.listeners.set(name, fn);
  }
  close() {}
}

afterEach(() => vi.unstubAllGlobals());

describe("Backups page", () => {
  it("renders subjects in the given order with flags, and names an unreachable source", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    render(
      <MemoryRouter>
        <BackupsPage loaderData={backupState} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("columnheader", { name: "Source check" })).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((r) => r.getAttribute("data-subject"))).toEqual(
      backupSubjects.map((s) => s.subject.key),
    );
    expect(screen.getByRole("alert").textContent).toContain("Source archive is unreachable");
    expect(FakeEventSource.last?.url).toBe("/api/backups/events");
  });

  it("shows the schedule of a covered VM and Not scheduled for the one no job covers (spec 109)", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    render(
      <MemoryRouter>
        <BackupsPage loaderData={backupState} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("columnheader", { name: "Schedule" })).toBeTruthy();
    const row = (key: string) => document.querySelector(`[data-subject="${key}"]`);
    const covered = row("vm:9001");
    expect(covered?.querySelector("[data-slot=backup-schedule]")?.textContent).toContain(
      "demo-nightly",
    );
    expect(covered?.querySelector("[data-slot=backup-schedule]")?.textContent).toContain("02:00");
    expect(row("vm:9004")?.textContent).toContain("Not scheduled");
    expect(screen.queryByTestId("schedules-unknown")).toBeNull();
  });

  it("says schedules are not known when no source reports jobs (spec 109)", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const sources = backupState.sources.map((s) => ({ ...s, schedules: false }));
    render(
      <MemoryRouter>
        <BackupsPage loaderData={{ ...backupState, sources }} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("columnheader", { name: "Schedule" })).toBeNull();
    expect(screen.getByTestId("schedules-unknown").textContent).toContain("not known");
  });

  it("replaces the state on a valid change event and ignores a malformed one", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    render(
      <MemoryRouter>
        <BackupsPage loaderData={backupState} />
      </MemoryRouter>,
    );
    const change = FakeEventSource.last?.listeners.get("change");
    change?.({ data: "not json" } as MessageEvent<string>);
    expect(screen.getAllByRole("row").length).toBe(backupSubjects.length + 1);
    change?.({ data: JSON.stringify({ ...backupState, subjects: [] }) } as MessageEvent<string>);
    await waitFor(() => expect(screen.getByText(/No backup subjects yet/)).toBeTruthy());
  });
});

describe("Backup subject page", () => {
  const detail = {
    subject: backupSubjects[2]?.subject,
    state: backupSubjects[2],
    recent: backupRecent,
    proofs: [],
  };
  const page = (canBackUp: boolean) => {
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/reports/backups/:key",
              element: (
                <BackupSubjectPage
                  loaderData={{ key: "vm:9001", detail, canBackUp, missing: false }}
                />
              ),
            },
          ],
        },
      ],
      { initialEntries: ["/estate/reports/backups/vm%3A9001"] },
    );
    return render(<RouterProvider router={router} />);
  };

  it("shows the covering jobs on the subject page (spec 109)", async () => {
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/reports/backups/:key",
              element: (
                <BackupSubjectPage
                  loaderData={{ key: "vm:9001", detail, canBackUp: false, missing: false }}
                />
              ),
            },
          ],
        },
      ],
      { initialEntries: ["/estate/reports/backups/vm%3A9001"] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Schedule" });
    expect(document.querySelector("[data-slot=backup-jobs]")?.textContent).toContain(
      "keep-daily=7, keep-weekly=4",
    );
  });

  it("words proof outcomes in the table as passed or failed (T049)", async () => {
    const proof = (outcome: "passed" | "failed", id: string) => ({
      ...(backupSubjects[2]?.proof.newestPassed as object),
      id,
      outcome,
    });
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/reports/backups/:key",
              element: (
                <BackupSubjectPage
                  loaderData={{
                    key: "vm:9001",
                    detail: { ...detail, proofs: [proof("passed", "a"), proof("failed", "b")] },
                    canBackUp: false,
                    missing: false,
                  }}
                />
              ),
            },
          ],
        },
      ],
      { initialEntries: ["/estate/reports/backups/vm%3A9001"] },
    );
    render(<RouterProvider router={router} />);
    await screen.findAllByLabelText("Restore passed");
    const badges = [...document.querySelectorAll("[data-slot=status-badge]")].map(
      (b) => b.textContent,
    );
    expect(badges).toContain("passed");
    expect(badges).toContain("failed");
    expect(badges).not.toContain("succeeded");
  });

  it("shows the restore proof on the backup it covers and No proof on the others", async () => {
    const covered = backupRecent[2];
    const proof = {
      ...(backupSubjects[2]?.proof.newestPassed as object),
      id: "p-covered",
      backupSourceName: covered?.sourceName,
      backupId: covered?.id,
      outcome: "passed",
    };
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/reports/backups/:key",
              element: (
                <BackupSubjectPage
                  loaderData={{
                    key: "vm:9001",
                    detail: { ...detail, proofs: [proof] },
                    canBackUp: false,
                    missing: false,
                  }}
                />
              ),
            },
          ],
        },
      ],
      { initialEntries: ["/estate/reports/backups/vm%3A9001"] },
    );
    render(<RouterProvider router={router} />);
    const head = await screen.findByRole("columnheader", { name: "Source check" });
    expect(head.getAttribute("title")).toBe(
      "The backup source's own integrity check. A restore proof is separate.",
    );
    expect(head.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Restore proof" })).toBeTruthy();
    const recentTable = screen.getAllByRole("table")[0] as HTMLElement;
    const rows = within(recentTable)
      .getAllByRole("row")
      .filter((r) => r.querySelector("td"));
    const withProof = rows[2]?.querySelectorAll("td")[5];
    expect(withProof?.textContent).toContain("passed");
    expect(withProof?.querySelector("a")?.getAttribute("href")).toBe("#proof-p-covered");
    expect(document.getElementById("proof-p-covered")).toBeTruthy();
    expect(rows.filter((r) => r.textContent?.includes("No proof")).length).toBe(2);
  });

  it("posts the proof body with the CSRF token to the encoded proofs path", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        id: "p1",
        version: 1,
        createdAt: "2026-12-09T12:00:00Z",
        subject: "vm:9001",
        backupSourceName: "hypervisor",
        backupId: backupRecent[0]?.id,
        backupAt: "2026-12-09T03:00:00Z",
        performedAt: "2026-12-09T12:00:00Z",
        restoredTo: "demo-scratch",
        checks: "Booted it",
        outcome: "passed",
        evidence: "",
        author: { kind: "operator", actor: "demo-operator" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    page(true);
    await userEvent.type(await screen.findByLabelText("Restored to"), "demo-scratch");
    await userEvent.type(screen.getByLabelText("What you checked"), "Booted it");
    await userEvent.click(screen.getByRole("button", { name: "Record restore proof" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/backups/subjects/vm%3A9001/proofs");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("tok-1");
    expect(JSON.parse(init.body as string)).toMatchObject({
      backupSourceName: "hypervisor",
      backupId: backupRecent[0]?.id,
      restoredTo: "demo-scratch",
      checks: "Booted it",
      outcome: "passed",
    });
  });

  it("shows Back up now only when the capability is reported", async () => {
    page(false);
    await screen.findByRole("heading", { name: "demo-web" });
    expect(screen.queryByRole("button", { name: "Back up now" })).toBeNull();
    page(true);
    expect((await screen.findAllByRole("button", { name: "Back up now" })).length).toBe(1);
  });
});
