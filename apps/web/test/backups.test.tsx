// Spec 030, Phase 5: the Backups page, the subject page and the proof form posting its body.
import { backupRecent, backupState, backupSubjects } from "@infra-plane/ui/lib/fixtures";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Backups from "../app/routes/estate.reports.backups";
import Subject from "../app/routes/estate.reports.backups.$key";

// The view reads the subject's drills; these tests are about the rest of the tab.
const getDrills = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getDrills: (...args: unknown[]) => getDrills(...args),
}));
const notConfigured = { configured: false, declared: [], drills: [], leftovers: [] };
beforeEach(() => getDrills.mockResolvedValue(notConfigured));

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
  const renderPage = (
    data: unknown = backupState,
    entry = "/estate/reports/backups",
    services: Record<string, string> = {},
  ) => {
    vi.stubGlobal("EventSource", FakeEventSource);
    return render(
      <MemoryRouter initialEntries={[entry]}>
        <BackupsPage loaderData={{ state: data, services }} />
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

  const declaredService = () => ({
    ...backupSubjects[0],
    subject: {
      ...(backupSubjects[0]?.subject as object),
      key: "service:db",
      kind: "service",
      name: "db",
      origin: "declared",
    },
  });

  it("links a service the catalog has to its own Backups tab", () => {
    renderPage({ ...backupState, subjects: [declaredService()] }, undefined, {
      "service:db": "db",
    });
    expect(document.querySelector('[data-subject="service:db"]')?.getAttribute("href")).toBe(
      "/estate/services/db/backups",
    );
  });

  it("links a declared service the catalog lacks to the report's subject page", () => {
    renderPage({ ...backupState, subjects: [declaredService()] });
    expect(document.querySelector('[data-subject="service:db"]')?.getAttribute("href")).toBe(
      "/estate/reports/backups/service%3Adb",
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
  const pageAt = (entry: string) => pageWith(detail, false, entry);
  const pageWith = (d: unknown, canBackUp = false, entry = "/estate/reports/backups/vm%3A9001") => {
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
                  loaderData={{ key: "vm:9001", detail: d, canBackUp, missing: false }}
                />
              ),
            },
          ],
        },
      ],
      { initialEntries: [entry] },
    );
    return render(<RouterProvider router={router} />);
  };
  const proofOf = (over: Record<string, unknown>) => ({
    ...(backupSubjects[2]?.proof.newestPassed as object),
    ...over,
  });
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
    await screen.findByText("The schedule");
    expect(document.querySelector("[data-slot=backup-jobs]")?.textContent).toContain(
      "keep-daily=7, keep-weekly=4",
    );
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
    await userEvent.click(await screen.findByText("Record a restore you did by hand"));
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

  it("opens with one sentence and the two buttons: the drill is the main one when drills are configured (spec 157 SC1)", async () => {
    getDrills.mockResolvedValue({ ...notConfigured, configured: true });
    page(true);
    const brief = await waitFor(() => {
      const el = document.querySelector("[data-slot=backup-brief]");
      if (!el) throw new Error("no brief");
      return el as HTMLElement;
    });
    expect(brief.querySelector("p")?.textContent).toContain("Backed up on a schedule: 02:00.");
    expect(brief.querySelector("p")?.textContent).toContain("The last backup is from ");
    expect(brief.querySelector("p")?.textContent).toContain("No restore has been proved yet.");
    await within(brief).findByRole("button", { name: "Run a restore drill" });
    const buttons = within(brief).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Run a restore drill", "Back up now"]);
    expect(buttons[0]?.getAttribute("class")).toContain("bg-primary");
    expect(buttons[1]?.getAttribute("class")).not.toContain("bg-primary");
  });

  it("makes Back up now the main and only button when drills are not configured (spec 157 SC1)", async () => {
    page(true);
    const brief = await waitFor(() => {
      const el = document.querySelector("[data-slot=backup-brief]");
      if (!el) throw new Error("no brief");
      return el as HTMLElement;
    });
    await waitFor(() => expect(getDrills).toHaveBeenCalled());
    const buttons = within(brief).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Back up now"]);
    expect(buttons[0]?.getAttribute("class")).toContain("bg-primary");
  });

  it("lists the backups newest first as one-line rows, a restore proved mark on the one with a proof (spec 157 SC2)", async () => {
    const covered = backupRecent[2];
    const proof = proofOf({
      id: "p-covered",
      backupSourceName: covered?.sourceName,
      backupId: covered?.id,
      outcome: "passed",
    });
    pageWith({ ...detail, proofs: [proof] });
    await waitFor(() =>
      expect(document.querySelectorAll("[data-slot=backup-item]").length).toBe(3),
    );
    const items = [...document.querySelectorAll("[data-slot=backup-item]")];
    expect(items.map((i) => i.querySelector("summary time")?.getAttribute("datetime"))).toEqual(
      backupRecent.map((b) => b.at),
    );
    expect(items[0]?.querySelector("summary time")?.getAttribute("title")).toBeTruthy();
    expect(items[0]?.querySelector("summary")?.textContent).toContain("12.4");
    expect(items[2]?.querySelector("summary [data-slot=proof-mark]")?.textContent).toBe(
      "restore proved",
    );
    expect(items[0]?.querySelector("[data-slot=proof-mark]")).toBeNull();
    // No table is left on the tab: neither the recent backups nor the proofs.
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Restore proofs" })).toBeNull();
  });

  it("opens a backup in place to where it is stored, its file name, the store's check and its proof (spec 157 SC2)", async () => {
    const [newest, , oldest] = backupRecent;
    const proof = proofOf({
      id: "p-covered",
      backupSourceName: oldest?.sourceName,
      backupId: oldest?.id,
      outcome: "passed",
      checks: "boot: passed\nhttp: passed",
      restoredTo: "scratch-host",
      author: { kind: "drill", planId: "urn:example:plan:d1" },
    });
    pageWith({ ...detail, proofs: [proof] });
    const items = await waitFor(() => {
      const els = [...document.querySelectorAll("[data-slot=backup-item]")];
      if (els.length === 0) throw new Error("no list");
      return els as HTMLElement[];
    });
    const first = items[0] as HTMLElement;
    expect(first.tagName).toBe("DETAILS");
    expect(first.hasAttribute("open")).toBe(false);
    expect(first.textContent).toContain(newest?.sourceName);
    expect(first.textContent).toContain(newest?.id);
    expect(within(first).getByText("No restore proved from this backup")).toBeTruthy();
    const last = items[2] as HTMLElement;
    expect(within(last).getByRole("list", { name: "Proof checks" })).toBeTruthy();
    expect(last.textContent).toContain("scratch-host");
    expect(within(last).getByRole("link", { name: "by drill" }).getAttribute("href")).toBe(
      "/plans/urn%3Aexample%3Aplan%3Ad1",
    );
    expect(last.querySelector("[id=proof-p-covered]")).toBeTruthy();
    expect(within(last).getByText(/checked/i)).toBeTruthy();
  });

  it("words proof outcomes inside the backup as passed or failed (T049)", async () => {
    const [a, b] = backupRecent;
    pageWith({
      ...detail,
      proofs: [
        proofOf({ id: "a", outcome: "passed", backupSourceName: a?.sourceName, backupId: a?.id }),
        proofOf({ id: "b", outcome: "failed", backupSourceName: b?.sourceName, backupId: b?.id }),
      ],
    });
    await screen.findAllByLabelText("Restore passed");
    const badges = [...document.querySelectorAll("[data-slot=status-badge]")].map(
      (el) => el.textContent,
    );
    expect(badges).toContain("passed");
    expect(badges).toContain("failed");
    expect(badges).not.toContain("succeeded");
    expect(
      [...document.querySelectorAll("summary [data-slot=proof-mark]")].map((m) => m.textContent),
    ).toEqual(["restore proved", "restore failed"]);
  });

  it("shows the newest 10 backups and reveals the rest on Show older backups (spec 157 SC2)", async () => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      ...(backupRecent[0] as object),
      id: `many-${i}`,
      at: new Date(Date.parse("2026-12-09T03:00:00Z") - i * 86400000).toISOString(),
    }));
    pageWith({ ...detail, recent: many });
    await waitFor(() =>
      expect(document.querySelectorAll("[data-slot=backup-item]").length).toBe(10),
    );
    await userEvent.click(screen.getByRole("button", { name: "Show older backups" }));
    expect(document.querySelectorAll("[data-slot=backup-item]").length).toBe(14);
    expect(screen.queryByRole("button", { name: "Show older backups" })).toBeNull();
  });

  it("offers no Show older backups button for 10 backups or fewer", async () => {
    pageWith(detail);
    await waitFor(() =>
      expect(document.querySelectorAll("[data-slot=backup-item]").length).toBe(3),
    );
    expect(screen.queryByRole("button", { name: "Show older backups" })).toBeNull();
  });

  it("says plainly when no backup has been seen", async () => {
    pageWith({ ...detail, recent: [] });
    expect(await screen.findByText("No backup has been seen for this subject.")).toBeTruthy();
  });

  it("shows a proof that matches no listed backup as a line under the list (spec 157 SC2)", async () => {
    pageWith({
      ...detail,
      proofs: [
        proofOf({
          id: "orphan",
          backupSourceName: "hypervisor",
          backupId: "gone-backup",
          backupAt: "2026-11-01T03:00:00Z",
          backupGone: true,
        }),
      ],
    });
    const line = await screen.findByText(
      /A restore was proved from a backup that is no longer listed/,
    );
    expect(line.textContent).toContain("gone-backup");
    expect(line.closest("[id=proof-orphan]")).toBeTruthy();
  });

  const footerItem = async (title: string) => {
    const summary = await screen.findByText(title);
    return summary.closest("details") as HTMLDetailsElement;
  };

  it("keeps the drill's checks, the schedule and the record-by-hand form closed by default, one click away (spec 157 SC3)", async () => {
    getDrills.mockResolvedValue({ ...notConfigured, configured: true });
    page(true);
    const titles = ["What a drill checks", "The schedule", "Record a restore you did by hand"];
    const items = [];
    for (const title of titles) items.push(await footerItem(title));
    for (const el of items) expect(el.open).toBe(false);
    await userEvent.click(within(items[2] as HTMLElement).getByText(titles[2] as string));
    expect(items[2]?.open).toBe(true);
    expect(
      within(items[2] as HTMLElement).getByRole("form", { name: "Record restore proof" }),
    ).toBeTruthy();
    expect(items[0]?.open).toBe(false);
    // The Schedule and Record restore proof cards and the Drills region are gone.
    expect(screen.queryByRole("heading", { name: "Schedule" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Drills" })).toBeNull();
  });

  it("opens the record-by-hand form when the address names #restore-proof (spec 157 SC3)", async () => {
    pageAt("/estate/reports/backups/vm%3A9001#restore-proof");
    const item = await footerItem("Record a restore you did by hand");
    await waitFor(() => expect(item.open).toBe(true));
    expect(item.id).toBe("restore-proof");
  });

  it("opens the drill's checks when the address names #drills", async () => {
    getDrills.mockResolvedValue({ ...notConfigured, configured: true });
    pageAt("/estate/reports/backups/vm%3A9001#drills");
    const item = await footerItem("What a drill checks");
    await waitFor(() => expect(item.open).toBe(true));
    expect(item.id).toBe("drills");
  });

  it("says in one muted line that drills are not configured, with no drills item (spec 157)", async () => {
    page(false);
    const line = await screen.findByText(/Restore drills are not configured/);
    expect(line.id || line.closest("[id=drills]")?.id).toBe("drills");
    expect(screen.queryByText("What a drill checks")).toBeNull();
  });

  it("names a VM no job covers in the schedule item", async () => {
    const unscheduled = { ...detail.state, jobs: [], flags: ["unscheduled"] };
    pageWith({ ...detail, state: unscheduled });
    const item = await footerItem("The schedule");
    expect(item.textContent).toContain("Not scheduled: no enabled backup job covers this VM.");
  });
});
