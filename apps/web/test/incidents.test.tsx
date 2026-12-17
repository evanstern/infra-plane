// Spec 066 phase 2: the incident page, its postmortem editor, the Declare dialog and the Incident
// pills. The api module's incident calls are mocked; nothing else is.
import type { IncidentView, PostmortemView } from "@infra-plane/contracts";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IncidentPage } from "../app/components/incidents/incident-view";
import { ApiError } from "../app/lib/api";
import {
  checkTitle,
  defaultSeverity,
  incidentIdFromParam,
  incidentPagePath,
  vmIdsOf,
} from "../app/lib/incidents";
import { INCIDENT_ID, incidentFixture, OPERATOR, postmortemFixture } from "./incident-fixtures";

const fns = {
  getIncident: vi.fn(),
  acknowledgeIncident: vi.fn(),
  addIncidentNote: vi.fn(),
  setIncidentMembers: vi.fn(),
  linkIncidentPlan: vi.fn(),
  resolveIncident: vi.fn(),
  reopenIncident: vi.fn(),
  getPostmortem: vi.fn(),
  editPostmortem: vi.fn(),
  filePostmortem: vi.fn(),
  unfilePostmortem: vi.fn(),
  createRebootPlan: vi.fn(),
  getPlan: vi.fn(),
  decidePlan: vi.fn(),
  applyPlan: vi.fn(),
};
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getIncident: (...a: unknown[]) => fns.getIncident(...a),
  acknowledgeIncident: (...a: unknown[]) => fns.acknowledgeIncident(...a),
  addIncidentNote: (...a: unknown[]) => fns.addIncidentNote(...a),
  setIncidentMembers: (...a: unknown[]) => fns.setIncidentMembers(...a),
  linkIncidentPlan: (...a: unknown[]) => fns.linkIncidentPlan(...a),
  resolveIncident: (...a: unknown[]) => fns.resolveIncident(...a),
  reopenIncident: (...a: unknown[]) => fns.reopenIncident(...a),
  getPostmortem: (...a: unknown[]) => fns.getPostmortem(...a),
  editPostmortem: (...a: unknown[]) => fns.editPostmortem(...a),
  filePostmortem: (...a: unknown[]) => fns.filePostmortem(...a),
  unfilePostmortem: (...a: unknown[]) => fns.unfilePostmortem(...a),
  createRebootPlan: (...a: unknown[]) => fns.createRebootPlan(...a),
  getPlan: (...a: unknown[]) => fns.getPlan(...a),
  decidePlan: (...a: unknown[]) => fns.decidePlan(...a),
  applyPlan: (...a: unknown[]) => fns.applyPlan(...a),
}));

beforeEach(() => {
  for (const f of Object.values(fns)) f.mockReset();
  fns.getIncident.mockResolvedValue(incidentFixture());
  fns.getPostmortem.mockResolvedValue(null);
  fns.getPlan.mockRejectedValue(new Error("not read"));
  window.history.replaceState(null, "", "/");
});
afterEach(cleanup);

function Where() {
  const l = useLocation();
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
}

function mount(
  incident: IncidentView = incidentFixture(),
  postmortem: PostmortemView | null = null,
  url = `/incidents/${INCIDENT_ID}`,
) {
  const router = createMemoryRouter(
    [
      {
        path: "/incidents/:id",
        element: (
          <>
            <IncidentPage
              initial={incident}
              initialPostmortem={postmortem}
              csrf="tok-1"
              nowMs={Date.parse("2026-12-12T08:30:00.000Z")}
            />
            <Where />
          </>
        ),
      },
      { path: "/plans/:id", element: <Where /> },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const resolved = (over: Partial<IncidentView> = {}) =>
  incidentFixture({
    status: "resolved",
    version: 4,
    resolvedAt: "2026-12-12T08:50:00.000Z",
    resolution: { text: "Restarted the proxy.", by: OPERATOR, at: "2026-12-12T08:50:00.000Z" },
    hasDraft: true,
    ...over,
  });

describe("incident helpers", () => {
  it("builds the page address and reads an incident id from a query value", () => {
    expect(incidentPagePath(INCIDENT_ID)).toBe(`/incidents/${INCIDENT_ID}`);
    expect(incidentIdFromParam(INCIDENT_ID)).toBe(INCIDENT_ID);
    expect(incidentIdFromParam("../x")).toBeNull();
    expect(incidentIdFromParam(null)).toBeNull();
  });

  it("checks the title, picks a default severity and lists the VMs to plan against", () => {
    expect(checkTitle("  ").ok).toBe(false);
    expect(checkTitle(" Down ")).toEqual({ ok: true, value: "Down" });
    expect(checkTitle("x".repeat(201)).ok).toBe(false);
    expect(defaultSeverity({ group: "cannot-wait" })).toBe("critical");
    expect(defaultSeverity({ group: "this-week" })).toBe("warning");
    expect(vmIdsOf(["vm:101", "node:pve", "vm:0", "vm:7"])).toEqual([101, 7]);
  });
});

describe("incident page", () => {
  it("shows the Incident pill, title, severity, entity, evidence, members and events; no list link", async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "demo-web is down" })).toBeTruthy();
    const header = screen.getByRole("article");
    expect(header.querySelector("[data-family=Incident][data-state=open]")).not.toBeNull();
    expect(within(header).getByText("critical")).toBeTruthy();
    expect(within(header).getByRole("link", { name: "vm:101" }).getAttribute("href")).toBe(
      "/estate/vms/101",
    );
    const timeline = screen.getByRole("region", { name: "Incident timeline" });
    expect(within(timeline).getByText("Incident declared: demo-web is down")).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Evidence" }));
    const evidence = screen.getByRole("table", { name: "Evidence" });
    expect(within(evidence).getByText(/HttpDown/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Change what belongs to this incident" }));
    const members = screen.getByRole("list", { name: "Members" });
    expect(within(members).getByRole("link", { name: "http-down on vm:101" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /all incidents/i })).toBeNull();
  });

  it("acknowledges with a note, sending the version, and shows the acknowledged state", async () => {
    const user = userEvent.setup();
    mount();
    fns.acknowledgeIncident.mockResolvedValue(
      incidentFixture({
        status: "acknowledged",
        version: 2,
        acknowledgedAt: "2026-12-12T08:05:00.000Z",
        acknowledgedBy: OPERATOR,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    const form = screen.getByRole("form", { name: "Acknowledge" });
    await user.click(within(form).getByLabelText("Note (optional)"));
    await user.paste("Looking at the proxy");
    await user.click(within(form).getByRole("button", { name: "Acknowledge incident" }));
    await waitFor(() =>
      expect(fns.acknowledgeIncident).toHaveBeenCalledWith(
        INCIDENT_ID,
        { note: "Looking at the proxy", expectedVersion: 1 },
        "tok-1",
      ),
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("article")
          .querySelector("[data-family=Incident][data-state=acknowledged]"),
      ).not.toBeNull(),
    );
    expect(screen.queryByRole("button", { name: "Acknowledge" })).toBeNull();
    expect(screen.getByRole("button", { name: "Resolve" })).toBeTruthy();
  });

  it("opens the Acknowledge form on arrival from the Inbox item's action", () => {
    mount(incidentFixture(), null, `/incidents/${INCIDENT_ID}?acknowledge=1`);
    expect(screen.getByRole("form", { name: "Acknowledge" })).toBeTruthy();
  });

  it("acknowledges without a note when the field is empty", async () => {
    const user = userEvent.setup();
    mount();
    fns.acknowledgeIncident.mockResolvedValue(incidentFixture({ status: "acknowledged" }));
    await user.click(screen.getByRole("button", { name: "Acknowledge" }));
    await user.click(screen.getByRole("button", { name: "Acknowledge incident" }));
    await waitFor(() =>
      expect(fns.acknowledgeIncident).toHaveBeenCalledWith(
        INCIDENT_ID,
        { expectedVersion: 1 },
        "tok-1",
      ),
    );
  });

  it("adds a note and lists it with its author", async () => {
    const user = userEvent.setup();
    mount();
    fns.addIncidentNote.mockResolvedValue(
      incidentFixture({
        version: 2,
        noteCount: 1,
        notes: [
          { id: "n1", at: "2026-12-12T08:10:00.000Z", by: OPERATOR, text: "Restarting nginx" },
        ],
      }),
    );
    const form = screen.getByRole("form", { name: "Add a note" });
    await user.click(within(form).getByLabelText("Add a note"));
    await user.paste("Restarting nginx");
    await user.click(within(form).getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(fns.addIncidentNote).toHaveBeenCalledWith(INCIDENT_ID, "Restarting nginx", 1, "tok-1"),
    );
    const timeline = screen.getByRole("region", { name: "Incident timeline" });
    expect(await within(timeline).findByText("Note: Restarting nginx")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Notes" })).toBeNull();
  });

  it("will not send an empty note", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Add note" }));
    expect(fns.addIncidentNote).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/note/i);
  });

  it("opens a reboot plan for the incident's VM, links it, and lands on the plan with a way back", async () => {
    const user = userEvent.setup();
    const router = mount();
    fns.createRebootPlan.mockResolvedValue({ id: "urn:example:plan:p1" });
    fns.linkIncidentPlan.mockResolvedValue(incidentFixture({ version: 2 }));
    await user.click(screen.getByRole("tab", { name: "Plans" }));
    await user.click(screen.getByRole("button", { name: "Open a reboot plan for vm:101" }));
    await waitFor(() => expect(fns.createRebootPlan).toHaveBeenCalledWith(101, "tok-1"));
    expect(fns.linkIncidentPlan).toHaveBeenCalledWith(
      INCIDENT_ID,
      "urn:example:plan:p1",
      1,
      "tok-1",
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/plans/urn%3Aexample%3Aplan%3Ap1"),
    );
    expect(router.state.location.search).toBe(`?incident=${INCIDENT_ID}`);
  });

  it("links an existing plan and lists it", async () => {
    const user = userEvent.setup();
    mount();
    fns.linkIncidentPlan.mockResolvedValue(
      incidentFixture({
        version: 2,
        plans: [{ planId: "plan-7", linkedAt: "2026-12-12T08:20:00.000Z", by: OPERATOR }],
      }),
    );
    await user.click(screen.getByRole("tab", { name: "Plans" }));
    await user.click(screen.getByLabelText("Link an existing plan"));
    await user.paste("plan-7");
    await user.click(screen.getByRole("button", { name: "Link plan" }));
    const plans = await screen.findByRole("list", { name: "Plans" });
    expect(within(plans).getByRole("link", { name: "plan-7" }).getAttribute("href")).toBe(
      "/plans/plan-7",
    );
    expect(fns.linkIncidentPlan).toHaveBeenCalledWith(INCIDENT_ID, "plan-7", 1, "tok-1");
  });

  it("removes a member", async () => {
    const user = userEvent.setup();
    mount();
    fns.setIncidentMembers.mockResolvedValue(incidentFixture({ version: 2, members: [] }));
    await user.click(screen.getByRole("tab", { name: "Evidence" }));
    await user.click(screen.getByRole("button", { name: "Change what belongs to this incident" }));
    await user.click(screen.getByRole("button", { name: "Remove member http-down on vm:101" }));
    expect(fns.setIncidentMembers).toHaveBeenCalledWith(
      INCIDENT_ID,
      { remove: [{ kind: "alert-group", id: "group-1" }] },
      1,
      "tok-1",
    );
  });

  it("resolves only with a resolution, then shows it and waits for the draft", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Resolve" }));
    const form = screen.getByRole("form", { name: "Resolve" });
    await user.click(within(form).getByRole("button", { name: "Resolve incident" }));
    expect(fns.resolveIncident).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/resolved/i);

    fns.resolveIncident.mockResolvedValue(resolved({ hasDraft: false }));
    await user.click(within(form).getByLabelText("Resolution"));
    await user.paste("Restarted the proxy.");
    await user.click(within(form).getByRole("button", { name: "Resolve incident" }));
    await waitFor(() =>
      expect(fns.resolveIncident).toHaveBeenCalledWith(
        INCIDENT_ID,
        "Restarted the proxy.",
        1,
        "tok-1",
      ),
    );
    expect(await screen.findByText(/Restarted the proxy\./)).toBeTruthy();
    expect(
      screen.getByRole("article").querySelector("[data-family=Incident][data-state=resolved]"),
    ).not.toBeNull();
    // The draft is asked for; the page says it is being written until it is there.
    expect(await screen.findByText(/Drafting the postmortem/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Add a note" })).toBeNull();
  });

  it("shows the draft once the job has written it", async () => {
    fns.getPostmortem.mockResolvedValue(postmortemFixture());
    window.history.replaceState(null, "", "/#postmortem");
    mount(resolved({ hasDraft: false }));
    expect(await screen.findByRole("form", { name: "Postmortem draft" })).toBeTruthy();
  });

  it("reopens a resolved incident", async () => {
    const user = userEvent.setup();
    mount(resolved(), postmortemFixture());
    fns.reopenIncident.mockResolvedValue(incidentFixture({ version: 5, hasDraft: true }));
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await waitFor(() => expect(fns.reopenIncident).toHaveBeenCalledWith(INCIDENT_ID, 4, "tok-1"));
    expect(await screen.findByRole("button", { name: "Acknowledge" })).toBeTruthy();
  });

  it("reloads the incident and says so when a write finds a newer version", async () => {
    const user = userEvent.setup();
    mount();
    fns.addIncidentNote.mockRejectedValue(
      new ApiError(
        "Request failed (409): The incident changed; reload and try again.",
        409,
        "incident.conflict",
        undefined,
        "The incident changed; reload and try again.",
      ),
    );
    fns.getIncident.mockResolvedValue(
      incidentFixture({ version: 3, title: "demo-web is down (updated)" }),
    );
    const form = screen.getByRole("form", { name: "Add a note" });
    await user.click(within(form).getByLabelText("Add a note"));
    await user.paste("x");
    await user.click(within(form).getByRole("button", { name: "Add note" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/changed/);
    expect(
      await screen.findByRole("heading", { level: 1, name: "demo-web is down (updated)" }),
    ).toBeTruthy();
  });
});

describe("postmortem editor", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/#postmortem");
  });

  it("shows the seven sections, the template note, the inferred count and the sources", () => {
    mount(resolved(), postmortemFixture());
    const form = screen.getByRole("form", { name: "Postmortem draft" });
    for (const title of [
      "Summary",
      "Impact",
      "Timeline",
      "Cause",
      "What went well",
      "What to change",
      "Follow-ups",
    ]) {
      expect(within(form).getByLabelText(title)).toBeTruthy();
    }
    expect(screen.getByText(/template filled from the records/)).toBeTruthy();
    expect(
      screen
        .getByRole("region", { name: "Postmortem" })
        .querySelectorAll("[data-family=Provenance]").length,
    ).toBe(6);
    const sources = screen.getByRole("list", { name: "Sources" });
    expect(within(sources).getByText("S1")).toBeTruthy();
  });

  it("saves only the edited sections with the draft's version", async () => {
    const user = userEvent.setup();
    mount(resolved(), postmortemFixture());
    expect((screen.getByRole("button", { name: "Save draft" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    const summary = screen.getByLabelText("Summary");
    fireEvent.change(summary, { target: { value: "A shorter summary. [S1]" } });
    fns.editPostmortem.mockResolvedValue(
      postmortemFixture({
        version: 2,
        editedAt: "2026-12-12T09:10:00.000Z",
        sections: postmortemFixture().sections.map((s) =>
          s.id === "summary" ? { ...s, body: "A shorter summary. [S1]" } : s,
        ),
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(fns.editPostmortem).toHaveBeenCalledWith(
        INCIDENT_ID,
        { sections: [{ id: "summary", body: "A shorter summary. [S1]" }], expectedVersion: 1 },
        "tok-1",
      ),
    );
    expect(await screen.findByText("Draft saved.")).toBeTruthy();
  });

  it("previews the filing, files on confirm, and shows the URN", async () => {
    const user = userEvent.setup();
    mount(resolved(), postmortemFixture());
    await user.click(screen.getByRole("button", { name: "File postmortem" }));
    const preview = screen.getByRole("region", { name: "File postmortem" });
    expect(within(preview).getByText(`urn:infra-plane:postmortem:${INCIDENT_ID}`)).toBeTruthy();
    expect(within(preview).getByText("knowledge-example")).toBeTruthy();
    expect(fns.filePostmortem).not.toHaveBeenCalled();

    const urn = `urn:infra-plane:postmortem:${INCIDENT_ID}`;
    fns.filePostmortem.mockResolvedValue(
      postmortemFixture({
        status: "filed",
        filed: {
          urn,
          store: "knowledge-example",
          filedAt: "2026-12-12T09:20:00.000Z",
          filedBy: OPERATOR,
        },
      }),
    );
    await user.click(within(preview).getByRole("button", { name: "File it" }));
    await waitFor(() =>
      expect(fns.filePostmortem).toHaveBeenCalledWith(
        INCIDENT_ID,
        { confirmReplace: false },
        "tok-1",
      ),
    );
    const filed = await screen.findByText("Filed", { selector: "span" });
    expect(filed.closest("[data-slot=postmortem-filed]")?.textContent).toContain(urn);
  });

  it("saves unsaved edits before it files, and cancelling files nothing", async () => {
    const user = userEvent.setup();
    mount(resolved(), postmortemFixture());
    fireEvent.change(screen.getByLabelText("Cause"), { target: { value: "A new cause." } });
    await user.click(screen.getByRole("button", { name: "File postmortem" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(fns.filePostmortem).not.toHaveBeenCalled();
    expect(fns.editPostmortem).not.toHaveBeenCalled();

    fns.editPostmortem.mockResolvedValue(postmortemFixture({ version: 2 }));
    fns.filePostmortem.mockResolvedValue(postmortemFixture({ version: 2 }));
    await user.click(screen.getByRole("button", { name: "File postmortem" }));
    await user.click(screen.getByRole("button", { name: "File it" }));
    await waitFor(() => expect(fns.filePostmortem).toHaveBeenCalled());
    expect(fns.editPostmortem).toHaveBeenCalled();
  });

  it("asks again before it replaces a filed postmortem, and can unfile it", async () => {
    const user = userEvent.setup();
    const filed = {
      urn: `urn:infra-plane:postmortem:${INCIDENT_ID}`,
      store: "knowledge-example",
      filedAt: "2026-12-12T09:20:00.000Z",
      filedBy: OPERATOR,
    };
    mount(resolved({ postmortem: filed }), postmortemFixture({ status: "filed", filed }));
    await user.click(screen.getByRole("button", { name: "File again" }));
    expect(screen.getByText(/deleted first and then written again/)).toBeTruthy();
    fns.filePostmortem.mockResolvedValue(postmortemFixture({ status: "filed", filed }));
    await user.click(screen.getByRole("button", { name: "Replace filed postmortem" }));
    await waitFor(() =>
      expect(fns.filePostmortem).toHaveBeenCalledWith(
        INCIDENT_ID,
        { confirmReplace: true },
        "tok-1",
      ),
    );

    fns.unfilePostmortem.mockResolvedValue(postmortemFixture());
    await user.click(screen.getByRole("button", { name: "Unfile" }));
    await user.click(screen.getByRole("button", { name: "Remove from the store" }));
    await waitFor(() => expect(fns.unfilePostmortem).toHaveBeenCalledWith(INCIDENT_ID, "tok-1"));
    expect(await screen.findByText(/removed from the store/)).toBeTruthy();
  });

  it("says why filing is unavailable and keeps the draft editable", async () => {
    mount(
      resolved(),
      postmortemFixture({
        filing: { available: false, reason: "no knowledge store is configured.", store: null },
      }),
    );
    expect(
      (screen.getByRole("button", { name: "File postmortem" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByText(/Filing is not available: no knowledge store is configured/),
    ).toBeTruthy();
    expect((screen.getByLabelText("Summary") as HTMLTextAreaElement).disabled).toBe(false);
  });

  it("names the store's refusal and keeps the draft", async () => {
    const user = userEvent.setup();
    mount(resolved(), postmortemFixture());
    fns.filePostmortem.mockRejectedValue(
      new ApiError(
        "Request failed (502): The knowledge store refused.",
        502,
        "postmortem.store_failed",
        undefined,
        "The knowledge store refused.",
      ),
    );
    await user.click(screen.getByRole("button", { name: "File postmortem" }));
    await user.click(screen.getByRole("button", { name: "File it" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/knowledge store refused/);
    expect(screen.getByLabelText("Summary")).toBeTruthy();
  });
});
