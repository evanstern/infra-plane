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
  const renderPage = (data: unknown = backupState, entry = "/estate/reports/backups") => {
    vi.stubGlobal("EventSource", FakeEventSource);
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <BackupsPage loaderData={data} />
      </MemoryRouter>,
    );
  };
  const subjectKeys = () =>
    [...document.querySelectorAll("[data-slot=backup-row]")].map((r) =>
      r.getAttribute("data-subject"),
    );

  it("opens on Needs you, in the given order, and names an unreachable source", () => {
    renderPage();
    const flagged = backupSubjects.filter((s) => s.flags.length > 0).map((s) => s.subject.key);
    expect(subjectKeys()).toEqual(flagged);
    expect(screen.getByRole("alert").textContent).toContain("Source archive is unreachable");
    expect(screen.getByTestId("report-sentence").textContent).toBe(
      "1 of 3 subjects are backed up with a restore proved. 2 need you.",
    );
    expect(FakeEventSource.last?.url).toBe("/api/backups/events");
  });

  it("says what is wrong in words on Needs you", () => {
    renderPage();
    const words = (key: string) =>
      document.querySelector(`[data-subject="${key}"] [data-slot=backup-why]`)?.textContent;
    expect(words("vm:9004")).toBe("No backup yet. Not on a schedule.");
    expect(words("vm:9002")).toContain("The store's check failed.");
  });

  it("shows every subject on All, with the subject, last backup, proof and a link to its Backups tab", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /All/ }));
    expect(subjectKeys()).toEqual(backupSubjects.map((s) => s.subject.key));
    expect(document.querySelector("[data-slot=backup-why]")).toBeNull();
    const web = document.querySelector('[data-subject="vm:9001"]');
    expect(web?.getAttribute("href")).toBe("/estate/vms/9001/backups");
    expect(web?.textContent).toContain("demo-web");
    expect(web?.textContent).toContain("Backed up");
    expect(web?.textContent).toContain("passed 4d ago");
    expect(web?.textContent).not.toContain("passed passed");
    expect(web?.querySelector('[role="img"][aria-label="VM"]')).toBeTruthy();
    // The store's check and the schedule are on the subject's own tab, not on the report.
    expect(screen.queryByRole("columnheader")).toBeNull();
    expect(screen.queryByText("Not scheduled")).toBeNull();
  });

  it("opens on All, and says so on Needs you, when nothing needs the operator", async () => {
    const calm = {
      ...backupState,
      subjects: backupSubjects.filter((s) => s.flags.length === 0),
    };
    renderPage(calm);
    expect(subjectKeys()).toEqual(["vm:9001"]);
    expect(screen.getByTestId("report-sentence").textContent).toContain("Nothing needs you.");
    await userEvent.click(screen.getByRole("tab", { name: /Needs you/ }));
    expect(
      screen.getByText("Nothing needs you.", { selector: "p:not([data-testid])" }),
    ).toBeTruthy();
  });

  it("opens on All through ?tab=all", () => {
    renderPage(backupState, "/estate/reports/backups?tab=all");
    expect(subjectKeys().length).toBe(backupSubjects.length);
  });

  it("links a declared service to its own Backups tab", () => {
    const service = {
      ...backupSubjects[0],
      subject: {
        ...(backupSubjects[0]?.subject as object),
        key: "service:db",
        kind: "service",
        name: "db",
        origin: "declared",
      },
    };
    renderPage({ ...backupState, subjects: [service] });
    expect(document.querySelector('[data-subject="service:db"]')?.getAttribute("href")).toBe(
      "/estate/services/db/backups",
    );
  });

  it("links a subject without an entity page to the report's subject page", async () => {
    const orphan = {
      ...backupSubjects[0],
      subject: { ...(backupSubjects[0]?.subject as object), key: "vm:7", origin: "orphaned" },
    };
    renderPage({ ...backupState, subjects: [orphan] });
    expect(document.querySelector('[data-subject="vm:7"]')?.getAttribute("href")).toBe(
      "/estate/reports/backups/vm%3A7",
    );
  });

  it("replaces the state on a valid change event and ignores a malformed one", async () => {
    renderPage();
    const change = FakeEventSource.last?.listeners.get("change");
    change?.({ data: "not json" } as MessageEvent<string>);
    expect(subjectKeys().length).toBe(2);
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
