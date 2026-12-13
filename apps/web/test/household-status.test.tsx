// Spec 133 SC6: the household status page, its minimal shell, the redirect, the service page's
// Status note control and the household block of the service form.
import type { HouseholdStatusView, StatusNoteView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HouseholdShell } from "../app/components/household/household-shell";
import { HouseholdStatus } from "../app/components/household/household-status";
import { StatusNoteControl } from "../app/components/household/status-note-control";
import { ServiceForm } from "../app/components/service-form";
import { SIGNED_OUT } from "../app/lib/api";
import {
  householdBadge,
  isoFromLocalInput,
  localInputValue,
  noteSummary,
  sinceText,
  useHouseholdRedirect,
} from "../app/lib/household";
import { entryFromForm, formFromEntry } from "../app/lib/services";
import StatusPage from "../app/routes/status";
import { shopEntry } from "./coverage-fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const STATUS: HouseholdStatusView = {
  readAt: "2026-12-12T12:00:00.000Z",
  services: [
    {
      id: "shop",
      name: "The family shop",
      description: "Where the family orders things online.",
      state: "slow",
      reason: { kind: "note", text: "Slower than usual while the nightly update runs." },
      since: "2026-12-12T11:00:00.000Z",
    },
    {
      id: "dns",
      name: "Network names",
      description: null,
      state: "working",
      reason: null,
      since: null,
    },
    {
      id: "proxy",
      name: "Web gateway",
      description: null,
      state: "not-working",
      reason: { kind: "incident", text: "The gateway is being replaced." },
      since: "2026-12-12T10:00:00.000Z",
    },
    {
      id: "photos",
      name: "Photos",
      description: null,
      state: "unknown",
      reason: null,
      since: null,
    },
  ],
};

describe("the status list", () => {
  it("shows each service with its name, a state word with an icon, and the reason line", () => {
    render(<HouseholdStatus status={STATUS} />);
    const rows = document.querySelectorAll("[data-slot=household-service]");
    expect([...rows].map((r) => r.getAttribute("data-state"))).toEqual([
      "slow",
      "working",
      "not-working",
      "unknown",
    ]);
    const shop = rows[0] as HTMLElement;
    expect(within(shop).getByRole("heading", { name: "The family shop" })).toBeTruthy();
    expect(within(shop).getByText("Slow")).toBeTruthy();
    expect(within(shop).getByText("Where the family orders things online.")).toBeTruthy();
    expect(within(shop).getByText("Slower than usual while the nightly update runs.")).toBeTruthy();
    // Text and an icon together, never colour alone.
    expect(shop.querySelector("[data-slot=household-state] svg")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("Working")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("Not working")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("The gateway is being replaced.")).toBeTruthy();
    expect(within(rows[3] as HTMLElement).getByText("Unknown")).toBeTruthy();
  });

  it("says since when for a state that is not Working, and says nothing for Working", () => {
    render(<HouseholdStatus status={STATUS} />);
    const rows = document.querySelectorAll("[data-slot=household-service]");
    expect((rows[0] as HTMLElement).textContent).toMatch(/since /);
    expect((rows[1] as HTMLElement).textContent).not.toMatch(/since /);
    expect(screen.getByText(/^Updated /)).toBeTruthy();
  });

  it("says nothing is listed yet when no service is marked", () => {
    render(<HouseholdStatus status={{ services: [], readAt: STATUS.readAt }} />);
    expect(screen.getByText(/Nothing is listed here yet/)).toBeTruthy();
  });

  it("shows nothing internal: no host, address, check or error wording", () => {
    render(<HouseholdStatus status={STATUS} />);
    const text = document.body.textContent ?? "";
    for (const internal of ["docker", "vm:", "stack:", "check", "error", "10."]) {
      expect(text.toLowerCase(), internal).not.toContain(internal);
    }
  });
});

describe("the state badge", () => {
  it("borrows the Check family look: working is up, slow is flapping, not working is down, unknown is silent", () => {
    expect(householdBadge("working")).toMatchObject({ label: "Working", token: "pill-ok-mid" });
    expect(householdBadge("slow")).toMatchObject({ label: "Slow" });
    expect(householdBadge("not-working")).toMatchObject({ label: "Not working" });
    expect(householdBadge("unknown")).toMatchObject({ label: "Unknown" });
    const icons = (["working", "slow", "not-working", "unknown"] as const).map(
      (s) => householdBadge(s).icon,
    );
    expect(new Set(icons).size).toBe(4);
  });

  it("formats since only when there is something to say", () => {
    const f = (iso: string) => `at ${iso}`;
    expect(sinceText("working", "2026-01-01T00:00:00Z", f)).toBeNull();
    expect(sinceText("slow", null, f)).toBeNull();
    expect(sinceText("not-working", "2026-01-01T00:00:00Z", f)).toBe(
      "since at 2026-01-01T00:00:00Z",
    );
  });

  it("round-trips an expiry through the local input", () => {
    const iso = "2026-12-12T18:30:00.000Z";
    expect(isoFromLocalInput(localInputValue(iso))).toBe(iso);
    expect(localInputValue(null)).toBe("");
    expect(isoFromLocalInput("")).toBeNull();
    expect(isoFromLocalInput("not a time")).toBeNull();
  });

  it("describes the note in words", () => {
    const base: StatusNoteView = {
      service: "shop",
      text: "a",
      expiresAt: null,
      setBy: "op",
      setAt: "2026-12-12T12:00:00.000Z",
      expired: false,
    };
    expect(noteSummary(null)).toMatch(/No note/);
    expect(noteSummary(base)).toMatch(/until you clear it/);
    expect(noteSummary({ ...base, expiresAt: "2026-12-13T00:00:00.000Z" })).toMatch(
      /until it expires/,
    );
    expect(noteSummary({ ...base, expired: true })).toMatch(/expired/);
  });
});

describe("the minimal shell", () => {
  it("has the app name, who is signed in and sign out, and no top bar, tree or assistant", () => {
    render(
      <MemoryRouter>
        <HouseholdShell displayName="Sam" csrf="tok-9">
          <p>Body</p>
        </HouseholdShell>
      </MemoryRouter>,
    );
    expect(screen.getByText("Signed in as Sam")).toBeTruthy();
    const signOut = screen.getByRole("button", { name: "Sign out" });
    const form = signOut.closest("form") as HTMLFormElement;
    expect(form.getAttribute("action")).toBe("/auth/sign-out");
    expect(form.getAttribute("method")).toBe("post");
    expect((form.querySelector("input[name=csrf]") as HTMLInputElement).value).toBe("tok-9");
    expect(screen.getByRole("main")).toBeTruthy();
    for (const absent of ["Main", "Estate tree", "Assistant", "Tabs"]) {
      expect(screen.queryByRole("navigation", { name: absent })).toBeNull();
    }
    expect(screen.queryByRole("button", { name: /Assistant|Account menu/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Inbox|Estate|Plans|Timeline/ })).toBeNull();
  });
});

describe("the status route", () => {
  const Page = StatusPage as unknown as (props: { loaderData: unknown }) => React.ReactNode;

  it("shows the list from the loader", () => {
    const router = createMemoryRouter([{ path: "/", element: <Page loaderData={STATUS} /> }]);
    render(<RouterProvider router={router} />);
    expect(screen.getByRole("heading", { name: "Is everything working?" })).toBeTruthy();
    expect(screen.getAllByText("Working")).toHaveLength(1);
  });

  it("shows the sign-in card when signed out", () => {
    const router = createMemoryRouter([{ path: "/", element: <Page loaderData={SIGNED_OUT} /> }]);
    render(<RouterProvider router={router} />);
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});

const where = vi.fn<(p: string) => void>();

function Probe({ enabled = true }: { enabled?: boolean }) {
  useHouseholdRedirect(enabled);
  where(useLocation().pathname);
  return null;
}

describe("the redirect", () => {
  beforeEach(() => {
    where.mockReset();
  });

  const me = (householdOnly: boolean) =>
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            engine: "cedar",
            enforcing: true,
            settings: false,
            canChange: false,
            householdOnly,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );

  it("sends a household-only person from an operator page to /status", async () => {
    vi.stubGlobal("fetch", me(true));
    render(
      <MemoryRouter initialEntries={["/estate"]}>
        <Probe />
      </MemoryRouter>,
    );
    await waitFor(() => expect(where).toHaveBeenLastCalledWith("/status"));
  });

  it("leaves anyone else where they are, and asks nothing when disabled", async () => {
    const fetchMock = me(false);
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter initialEntries={["/estate"]}>
        <Probe />
      </MemoryRouter>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(where).toHaveBeenLastCalledWith("/estate");
    cleanup();
    const idle = me(true);
    vi.stubGlobal("fetch", idle);
    render(
      <MemoryRouter initialEntries={["/status"]}>
        <Probe enabled={false} />
      </MemoryRouter>,
    );
    expect(idle).not.toHaveBeenCalled();
  });
});

describe("the Status note control", () => {
  const note: StatusNoteView = {
    service: "shop",
    text: "Back after the update.",
    expiresAt: null,
    setBy: "operator",
    setAt: "2026-12-12T12:00:00.000Z",
    expired: false,
  };
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  function renderControl(fetchMock: ReturnType<typeof vi.fn>) {
    vi.stubGlobal("fetch", fetchMock);
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          element: <StatusNoteControl service="shop" />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
  }

  it("shows the note, replaces it with PUT and the CSRF token, and clears it with DELETE", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (init?.method === "PUT") return json({ ...note, text: "Fixed soon." });
      if (init?.method === "DELETE") return json({ cleared: note });
      return json({ note });
    });
    renderControl(fetchMock);
    const input = (await screen.findByLabelText("Note")) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("Back after the update."));
    expect(screen.getByText(/Shown to the household until you clear it/)).toBeTruthy();

    await userEvent.clear(input);
    await userEvent.type(input, "Fixed soon.");
    await userEvent.click(screen.getByRole("button", { name: "Replace note" }));
    await waitFor(() => expect(calls.some(([, i]) => i?.method === "PUT")).toBe(true));
    const put = calls.find(([, i]) => i?.method === "PUT") as [string, RequestInit];
    expect(put[0]).toBe("/api/services/shop/status-note");
    expect(new Headers(put[1].headers).get("x-csrf-token")).toBe("tok-1");
    expect(JSON.parse(String(put[1].body))).toEqual({ text: "Fixed soon.", expiresAt: null });

    await userEvent.click(screen.getByRole("button", { name: "Clear note" }));
    await waitFor(() => expect(calls.some(([, i]) => i?.method === "DELETE")).toBe(true));
    await waitFor(() => expect(screen.getByText(/No note/)).toBeTruthy());
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("");
  });

  it("sends the expiry as an ISO time and shows a refusal in words", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PUT"
        ? new Response(
            JSON.stringify({ error: { code: "household.note_invalid", message: "Too long." } }),
            { status: 400, headers: { "content-type": "application/json" } },
          )
        : json({ note: null }),
    );
    renderControl(fetchMock);
    await screen.findByLabelText("Note");
    await userEvent.type(screen.getByLabelText("Note"), "Short.");
    await userEvent.type(
      screen.getByLabelText("Stop showing it at (optional)"),
      "2030-01-01T10:00",
    );
    await userEvent.click(screen.getByRole("button", { name: "Set note" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Too long|invalid|400/i);
    const put = fetchMock.mock.calls.find(([, i]) => i?.method === "PUT") as unknown as [
      string,
      RequestInit,
    ];
    const sent = JSON.parse(String(put[1].body)) as { expiresAt: string };
    expect(sent.expiresAt).toMatch(/^2030-01-01T\d\d:\d\d:00\.000Z$/);
  });
});

describe("the household block of the service form", () => {
  it("starts from the entry and sends the block back", () => {
    const form = formFromEntry({
      ...shopEntry,
      household: { show: true, name: "The family shop", description: "Orders." },
    });
    expect(form).toMatchObject({
      householdShow: true,
      householdName: "The family shop",
      householdDescription: "Orders.",
    });
    const out = entryFromForm(form, 2);
    expect(out.ok && out.request.household).toEqual({
      show: true,
      name: "The family shop",
      description: "Orders.",
    });
  });

  it("sends no block for a service that is not listed and has nothing written", () => {
    const out = entryFromForm(formFromEntry(shopEntry), 2);
    expect(out.ok && out.request.household).toBeNull();
    const hidden = entryFromForm({ ...formFromEntry(shopEntry), householdName: "Shop" }, 2);
    expect(hidden.ok && hidden.request.household).toEqual({ show: false, name: "Shop" });
  });

  it("refuses a name or description that is too long", () => {
    const out = entryFromForm(
      {
        ...formFromEntry(shopEntry),
        householdName: "x".repeat(81),
        householdDescription: "y".repeat(201),
      },
      2,
    );
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.errors.householdName).toMatch(/80/);
      expect(out.errors.householdDescription).toMatch(/200/);
    }
  });

  it("edits the flag and the friendly name in the form", async () => {
    const onSaved = vi.fn();
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ...shopEntry, version: 4 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          element: <ServiceForm initial={shopEntry} onSaved={onSaved} onCancel={vi.fn()} />,
        },
      ],
      { initialEntries: ["/"] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByRole("form", { name: "Service facts" });
    await userEvent.click(screen.getByLabelText("Show this service on the household status page"));
    await userEvent.type(screen.getByLabelText("Name on the status page"), "The family shop");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).household).toEqual({
      show: true,
      name: "The family shop",
    });
  });
});
