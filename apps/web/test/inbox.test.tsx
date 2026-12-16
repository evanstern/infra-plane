// Spec 034, T010: the Inbox screens. The routes run in a memory router over a stateful fake of the
// Inbox API, so the real client parses contract-shaped responses and every write is observable.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useLoaderData } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantPanel } from "../app/components/assistant/assistant-panel";
import {
  type AssistantApi,
  AssistantProvider,
  useAssistant,
} from "../app/components/assistant/assistant-provider";
import { registerEvidenceBody } from "../app/components/inbox/evidence-bodies";
import { setAssistSelection } from "../app/lib/assist-selection";
import { inboxItemPath } from "../app/lib/inbox";
import { applyUiIntent, resetUiIntents } from "../app/lib/ui-intents";
import * as Layout from "../app/routes/inbox";
import * as ItemRoute from "../app/routes/inbox.$item";
import {
  ALL_ITEMS,
  APPROVED_ITEM,
  createFakeInbox,
  FAILED_ITEM,
  type FakeInbox,
  NO_BACKUP_ITEM,
  NOW,
  PLAN_ITEM,
  planDetailOf,
  UNPROVEN_ITEM,
} from "./inbox-fixture";

const probe: { api: AssistantApi } = { api: undefined as unknown as AssistantApi };
function Probe() {
  probe.api = useAssistant();
  return null;
}
function Frame() {
  return (
    <AssistantProvider initialMode="docked">
      <Probe />
      <Outlet />
      <AssistantPanel />
    </AssistantProvider>
  );
}

/** Route modules take `loaderData` as a prop; the framework passes it, a plain router does not. */
function withLoaderData(Page: unknown): React.ComponentType {
  const Component = Page as React.ComponentType<{ loaderData: unknown }>;
  return function Wrapped() {
    return <Component loaderData={useLoaderData()} />;
  };
}

function mount(path: string, fake: FakeInbox) {
  vi.stubGlobal("fetch", fake.fetch);
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        Component: Frame,
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            path: "inbox",
            Component: withLoaderData(Layout.default),
            loader: Layout.clientLoader,
            handle: Layout.handle,
            children: [
              {
                path: ":item",
                Component: withLoaderData(ItemRoute.default),
                loader: ItemRoute.clientLoader as never,
                handle: ItemRoute.handle,
              },
            ],
          },
          { path: "plans/:id", element: <p>Plan page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const utils = render(<RouterProvider router={router} />);
  return { router, ...utils };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const POSTS = (fake: FakeInbox) => fake.calls.filter((c) => c.method === "POST");

describe("Inbox list", () => {
  it("groups items under headings with counts as text, oldest first, hiding empty groups", async () => {
    mount("/inbox", createFakeInbox());
    expect(await screen.findByRole("heading", { level: 1, name: "Inbox" })).toBeTruthy();
    expect(screen.getByText(/4 items need you/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cannot wait, 2 items" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "This week, 2 items" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /When you can/ })).toBeNull();

    const rows = screen.getAllByRole("link", {
      name: /needs approval|failed verification|no backup|no restore proof/,
    });
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(
      ALL_ITEMS.map((i) => inboxItemPath(i.id)),
    );
  });

  it("encodes item ids into one path segment, colons and slashes included", async () => {
    mount("/inbox", createFakeInbox());
    const link = await screen.findByRole("link", { name: /no restore proof/ });
    expect(link.getAttribute("href")).toBe("/inbox/backup.unproven%3Aservice%3Adb%2Fmain");
  });

  it("shows pill, entity, since word and the next action on a row; a null since shows the word alone", async () => {
    mount("/inbox", createFakeInbox());
    const failed = await screen.findByRole("link", { name: /failed verification/ });
    expect(within(failed).getByText("verification failed")).toBeTruthy();
    expect(within(failed).getByText("demo-db")).toBeTruthy();
    expect(within(failed).getByText("6h 0m failed verification")).toBeTruthy();
    expect(within(failed).getByText("Back up now")).toBeTruthy();
    const unproven = screen.getByRole("link", { name: /no restore proof/ });
    expect(within(unproven).getByText("never proved")).toBeTruthy();
  });

  it("says nothing needs the operator when the list is empty, and still shows the Quiet panel", async () => {
    mount("/inbox", createFakeInbox([]));
    expect(await screen.findByText("Nothing needs you")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Quiet/ })).toBeTruthy();
  });

  it("marks the selected item with aria-current", async () => {
    mount(`/inbox/${encodeURIComponent(FAILED_ITEM.id)}`, createFakeInbox());
    const row = await screen.findByRole("link", { name: /failed verification/ });
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(
      screen.getByRole("link", { name: /needs approval/ }).getAttribute("aria-current"),
    ).toBeNull();
  });
});

describe("Quiet panel", () => {
  it("shows quiet lines with links, sources with Check pills and ages, the total and the rule", async () => {
    mount("/inbox", createFakeInbox());
    const quiet = await screen.findByRole("region", { name: /Quiet/ });
    const line = within(quiet).getByRole("link", { name: /8 of 11 backup subjects/ });
    expect(line.getAttribute("href")).toBe("/estate/reports/backups");
    expect(within(quiet).getByText("1 of 3 reads answered")).toBeTruthy();
    const sources = within(quiet).getByRole("list", { name: "Reads" });
    const rows = within(sources).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0] as HTMLElement).getByText("Proxmox: VMs")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("up")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText(/1m ago/)).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("down")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText(/connection refused/)).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("silent")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText(/no report yet/)).toBeTruthy();
    expect(within(quiet).getByText(/Nothing moves up by itself/)).toBeTruthy();
  });

  it("lists the inventory read and the backup read of one host as two distinct rows", async () => {
    const fake = createFakeInbox();
    fake.quiet.sources = [
      {
        name: "hypervisor",
        kind: "hypervisor",
        reads: "inventory",
        label: "Proxmox: VMs",
        check: "up",
        lastReadAt: null,
        reason: null,
      },
      {
        name: "hypervisor",
        kind: "hypervisor",
        reads: "backups",
        label: "Proxmox: backups",
        check: "up",
        lastReadAt: null,
        reason: null,
      },
    ];
    fake.quiet.reporting = { up: 2, total: 2 };
    mount("/inbox", fake);
    const quiet = await screen.findByRole("region", { name: /Quiet/ });
    const rows = within(within(quiet).getByRole("list", { name: "Reads" })).getAllByRole(
      "listitem",
    );
    expect(rows.map((r) => within(r).getByText(/^Proxmox: /).textContent)).toEqual([
      "Proxmox: VMs",
      "Proxmox: backups",
    ]);
  });

  it("is replaced by the evidence view when an item is selected", async () => {
    mount(`/inbox/${encodeURIComponent(FAILED_ITEM.id)}`, createFakeInbox());
    await screen.findByRole("heading", { level: 2, name: FAILED_ITEM.title });
    expect(screen.queryByRole("region", { name: /Quiet/ })).toBeNull();
  });
});

describe("Evidence view", () => {
  const open = (item = FAILED_ITEM, fake = createFakeInbox()) => {
    const utils = mount(`/inbox/${encodeURIComponent(item.id)}`, fake);
    return { fake, ...utils };
  };

  it("shows title, pill, entity link, since, the primary action, evidence rows, reason, links and the three actions", async () => {
    open();
    const detail = await screen.findByRole("article", { name: FAILED_ITEM.title });
    expect(within(detail).getByText("verification failed")).toBeTruthy();
    expect(within(detail).getByRole("link", { name: "demo-db" }).getAttribute("href")).toBe(
      "/estate/vms/9002",
    );
    expect(within(detail).getByText("6h 0m failed verification")).toBeTruthy();
    expect(within(detail).getByRole("link", { name: "Back up now" }).getAttribute("href")).toBe(
      "/estate/vms/9002/backups",
    );
    const facts = within(detail).getByRole("table", { name: "Evidence" });
    const rows = within(facts).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("backups: archive-example-01")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("6h 0m ago")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).queryByText(/last confirmed/)).toBeNull();
    expect(within(rows[1] as HTMLElement).getByText(/last confirmed/)).toBeTruthy();
    expect(within(detail).getByText(FAILED_ITEM.rankReason)).toBeTruthy();
    expect(within(detail).getByText(/needs a plan kind that does not exist yet/)).toBeTruthy();
    expect(within(detail).getByRole("link", { name: "Backups report" }).getAttribute("href")).toBe(
      "/estate/reports/backups",
    );
    for (const name of ["Snooze", "Dismiss", "Ask about this"]) {
      expect(within(detail).getByRole("button", { name })).toBeTruthy();
    }
  });

  it("offers Investigate on an alert kind, disabled with its reason without an investigator runtime (spec 053)", async () => {
    open();
    const detail = await screen.findByRole("article", { name: FAILED_ITEM.title });
    const button = within(detail).getByRole("button", { name: "Investigate" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(within(detail).getByText(/No investigator runtime/)).toBeTruthy();
    expect(within(detail).getByRole("link", { name: "Add one in Settings" })).toBeTruthy();
  });

  it("enables Investigate when an investigator runtime exists, and offers none on a plan item", async () => {
    const fake = createFakeInbox();
    const inner = fake.fetch;
    fake.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/agents/runtimes"
        ? new Response(
            JSON.stringify({
              runtimes: [
                {
                  id: "rt-1",
                  name: "demo-investigator",
                  kind: "fake",
                  role: "investigator",
                  baseUrl: null,
                  apiKeyEnv: null,
                  keyId: "key-1",
                  keyPrefix: "ipk_abc",
                  createdAt: NOW.toISOString(),
                  revokedAt: null,
                },
              ],
              kinds: ["fake"],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          )
        : inner(input, init)) as typeof fetch;
    open(FAILED_ITEM, fake);
    const detail = await screen.findByRole("article", { name: FAILED_ITEM.title });
    await waitFor(() =>
      expect(
        (within(detail).getByRole("button", { name: "Investigate" }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    cleanup();
    open(PLAN_ITEM, fake);
    const plan = await screen.findByRole("article", { name: PLAN_ITEM.title });
    expect(within(plan).queryByRole("button", { name: "Investigate" })).toBeNull();
  });

  describe("a plan item (spec 149)", () => {
    const list = () => screen.getByRole("region", { name: /Cannot wait/ });

    it("shows the plan block with its buttons in place of the single link, keeping Ask, Snooze and Dismiss", async () => {
      open(PLAN_ITEM);
      const detail = await screen.findByRole("article", { name: PLAN_ITEM.title });
      expect(await within(detail).findByRole("button", { name: "Approve and run" })).toBeTruthy();
      expect(within(detail).getByRole("button", { name: "Approve only" })).toBeTruthy();
      expect(within(detail).getByRole("button", { name: "Reject" })).toBeTruthy();
      expect(within(detail).queryByRole("link", { name: "Review and approve" })).toBeNull();
      for (const name of ["Snooze", "Dismiss", "Ask about this"]) {
        expect(within(detail).getByRole("button", { name })).toBeTruthy();
      }
      expect(within(detail).getByRole("table", { name: "Evidence" })).toBeTruthy();
    });

    it("approves only from the pane, sending the version shown; the list swaps to the approved item; Run now applies and the item leaves", async () => {
      const { fake } = open(PLAN_ITEM);
      const detail = await screen.findByRole("article", { name: PLAN_ITEM.title });
      await userEvent.click(await within(detail).findByRole("button", { name: "Approve only" }));
      const post = POSTS(fake).find((c) => c.url.endsWith("/approve"));
      expect(post?.body).toEqual({ planVersion: 1 });
      expect(post?.csrf).toBe("tok-1");

      // The pane keeps the plan, now approved, with Run now; the list has the new kind.
      const run = await within(detail).findByRole("button", { name: "Run now" });
      await waitFor(() =>
        expect(screen.getByRole("link", { name: /Approved, not run/ })).toBeTruthy(),
      );
      expect(screen.queryByRole("link", { name: /needs approval/ })).toBeNull();
      expect(list()).toBeTruthy();

      await userEvent.click(run);
      expect(POSTS(fake).some((c) => c.url.endsWith("/apply"))).toBe(true);
      await waitFor(() =>
        expect(screen.queryByRole("link", { name: /Approved, not run/ })).toBeNull(),
      );
      expect(await within(detail).findByText(/The VM restarted/)).toBeTruthy();
    });

    it("reads an applying plan again every 2 seconds until it settles", async () => {
      vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
      vi.setSystemTime(NOW);
      const fake = createFakeInbox();
      fake.plan = planDetailOf({ status: "applying", version: 3 });
      open(PLAN_ITEM, fake);
      const detail = await screen.findByRole("article", { name: PLAN_ITEM.title });
      await within(detail).findByText(/Step \d of \d/);
      const reads = () =>
        fake.calls.filter((c) => c.method === "GET" && c.url.includes("/api/plans/"));
      const before = reads().length;
      fake.plan = planDetailOf({
        status: "applied",
        outcome: "succeeded",
        outcomeMessage: "Done in a blink.",
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2100);
      });
      expect(reads().length).toBeGreaterThan(before);
      expect(await within(detail).findByText(/Done in a blink/)).toBeTruthy();
      // Settled: no further reads.
      const settled = reads().length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000);
      });
      expect(reads().length).toBe(settled);
    });

    it("rejects from the pane and the item leaves the list", async () => {
      const { fake } = open(PLAN_ITEM);
      const detail = await screen.findByRole("article", { name: PLAN_ITEM.title });
      await userEvent.click(await within(detail).findByRole("button", { name: "Reject" }));
      expect(POSTS(fake).some((c) => c.url.endsWith("/reject"))).toBe(true);
      await waitFor(() =>
        expect(screen.queryByRole("link", { name: /needs approval/ })).toBeNull(),
      );
    });

    it("shows the approved item's pane as the block with Run now", async () => {
      const fake = createFakeInbox([APPROVED_ITEM, FAILED_ITEM]);
      fake.plan = planDetailOf({ status: "approved", version: 2 });
      open(APPROVED_ITEM, fake);
      const detail = await screen.findByRole("article", { name: APPROVED_ITEM.title });
      expect(await within(detail).findByRole("button", { name: "Run now" })).toBeTruthy();
      expect(within(detail).queryByRole("link", { name: "Run it" })).toBeNull();
    });

    it("offers no approve or run control on a destructive plan, only the plan page", async () => {
      const fake = createFakeInbox();
      fake.plan = planDetailOf({ destructive: true });
      open(PLAN_ITEM, fake);
      const detail = await screen.findByRole("article", { name: PLAN_ITEM.title });
      await within(detail).findByRole("link", { name: /Open the plan page/ });
      expect(within(detail).queryByRole("button", { name: /Approve/ })).toBeNull();
    });

    it("falls back to the link to the plan page when the plan cannot be read", async () => {
      const fake = createFakeInbox();
      const inner = fake.fetch;
      fake.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).startsWith("/api/plans/")
          ? new Response(JSON.stringify({ error: { code: "not-found", message: "no plan" } }), {
              status: 404,
              headers: { "content-type": "application/json" },
            })
          : inner(input, init)) as typeof fetch;
      open(PLAN_ITEM, fake);
      const detail = await screen.findByRole("article", { name: PLAN_ITEM.title });
      const link = await within(detail).findByRole("link", { name: "Open the plan page" });
      expect(link.getAttribute("href")).toBe("/plans/urn%3Aexample%3Aplan%3Ap1");
    });
  });

  it("links the proof form for a restore proof item, anchor included", async () => {
    open(UNPROVEN_ITEM);
    const link = await screen.findByRole("link", { name: "Record a restore proof" });
    expect(link.getAttribute("href")).toMatch(/#restore-proof$/);
  });

  it("gives a way back to the list for the narrow, pushed page", async () => {
    open();
    const back = await screen.findByRole("link", { name: "Back to the list" });
    expect(back.getAttribute("href")).toBe("/inbox");
  });

  it("renders the body a kind registered, and rows only for a kind without one", async () => {
    registerEvidenceBody("backup.verification-failed", ({ item }) => (
      <p>Body for {item.entity.name}</p>
    ));
    open();
    expect(await screen.findByText("Body for demo-db")).toBeTruthy();
    registerEvidenceBody("backup.verification-failed", null);
  });

  it("says the item is resolved when it is gone, and offers the list", async () => {
    mount(`/inbox/${encodeURIComponent("backup.no-backup:vm:1")}`, createFakeInbox());
    expect(await screen.findByText(/no longer in the Inbox/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the Inbox" }).getAttribute("href")).toBe(
      "/inbox",
    );
  });

  it("opens the assistant panel with 'Inbox · <title>' as the view, passing the button as opener", async () => {
    open();
    expect(probe.api).toBeDefined();
    await userEvent.click(await screen.findByRole("button", { name: "Ask about this" }));
    expect(probe.api.open).toBe(true);
    expect(probe.api.view.name).toBe(`Inbox · ${FAILED_ITEM.title}`);
    expect(probe.api.openerRef.current?.textContent).toContain("Ask about this");
  });
});

/** Opens "Pick a time", chooses the day and the time, and presses Set. */
async function pickTime(form: HTMLElement, day: RegExp, time: string) {
  await userEvent.click(within(form).getByRole("button", { name: "Pick a time" }));
  const dialog = await screen.findByRole("dialog", { name: "Pick a time" });
  await userEvent.click(within(dialog).getByRole("button", { name: day }));
  fireEvent.change(within(dialog).getByLabelText("Time"), { target: { value: time } });
  await userEvent.click(within(dialog).getByRole("button", { name: "Set" }));
}

describe("Snooze and dismiss", () => {
  const open = (item = FAILED_ITEM) => {
    const fake = createFakeInbox();
    mount(`/inbox/${encodeURIComponent(item.id)}`, fake);
    return fake;
  };

  it("needs a reason and an end time before it sends anything", async () => {
    const fake = open();
    await userEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    const form = screen.getByRole("form", { name: "Snooze" });
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));
    expect(within(form).getByText("Give a reason.")).toBeTruthy();
    expect(within(form).getByText("Choose when the snooze ends.")).toBeTruthy();

    // A time picked earlier today is already past.
    await userEvent.type(within(form).getByLabelText("Reason"), "Waiting on the vendor");
    await pickTime(form, /December 11/, "09:00");
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));
    expect(within(form).getByText("The end time must be in the future.")).toBeTruthy();
    expect(POSTS(fake)).toHaveLength(0);
  });

  it("offers 1 hour, 12 hours, 24 hours and next week, and shows the chosen end time", async () => {
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    const form = screen.getByRole("form", { name: "Snooze" });
    for (const name of ["1 hour", "12 hours", "24 hours", "Next week", "Pick a time"]) {
      expect(within(form).getByRole("button", { name })).toBeTruthy();
    }
    expect(within(form).getByRole("group", { name: "Snooze until" })).toBeTruthy();
    expect(form.querySelector('input[type="datetime-local"]')).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "24 hours" }));
    expect(within(form).getByText("Until Sat 12 Dec, 12:00")).toBeTruthy();
    expect(
      within(form).getByRole("button", { name: "24 hours" }).getAttribute("aria-pressed"),
    ).toBe("true");
    // NOW is Friday 11 Dec 12:00 UTC: next week is Monday 14 Dec, 09:00.
    await userEvent.click(within(form).getByRole("button", { name: "Next week" }));
    expect(within(form).getByText("Until Mon 14 Dec, 09:00")).toBeTruthy();
    expect(
      within(form).getByRole("button", { name: "24 hours" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("snoozes with a quick choice: one POST with the CSRF token, and the item leaves the list", async () => {
    const fake = open();
    await userEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    const form = screen.getByRole("form", { name: "Snooze" });
    await userEvent.type(within(form).getByLabelText("Reason"), "  Waiting on the vendor  ");
    await userEvent.click(within(form).getByRole("button", { name: "24 hours" }));
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));

    expect(await screen.findByText(/3 items need you/)).toBeTruthy();
    const posts = POSTS(fake);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      url: `/api/inbox/${encodeURIComponent(FAILED_ITEM.id)}/snooze`,
      csrf: "tok-1",
      body: { reason: "Waiting on the vendor", until: "2026-12-12T12:00:00.000Z" },
    });
    expect(screen.queryByRole("link", { name: /failed verification/ })).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Snoozed/);
  });

  it("snoozes with the picker: a day and a time fill the same end time", async () => {
    const fake = open();
    await userEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    const form = screen.getByRole("form", { name: "Snooze" });
    await userEvent.type(within(form).getByLabelText("Reason"), "Maintenance window");
    await pickTime(form, /December 16/, "14:30");
    expect(within(form).getByText("Until Wed 16 Dec, 14:30")).toBeTruthy();
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));

    expect(await screen.findByText(/3 items need you/)).toBeTruthy();
    expect(POSTS(fake)[0]).toMatchObject({
      body: { reason: "Maintenance window", until: "2026-12-16T14:30:00.000Z" },
    });
  });

  it("opens the picker from the keyboard, moves between days with the arrows and closes on Escape", async () => {
    open();
    await userEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    const form = screen.getByRole("form", { name: "Snooze" });
    const trigger = within(form).getByRole("button", { name: "Pick a time" });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Pick a time" });
    expect(within(dialog).getByLabelText("Time")).toBeTruthy();
    const day = within(dialog).getByRole("button", { name: /December 12/ });
    day.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement?.textContent).toBe("13");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pick a time" })).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("dismisses with a reason only", async () => {
    const fake = open();
    await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    const form = screen.getByRole("form", { name: "Dismiss" });
    expect(within(form).queryByLabelText("Snooze until")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));
    expect(within(form).getByText("Give a reason.")).toBeTruthy();
    expect(POSTS(fake)).toHaveLength(0);
    await userEvent.type(within(form).getByLabelText("Reason"), "Known, tracked elsewhere");
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(/3 items need you/)).toBeTruthy();
    expect(POSTS(fake)[0]).toMatchObject({
      url: `/api/inbox/${encodeURIComponent(FAILED_ITEM.id)}/dismiss`,
      body: { reason: "Known, tracked elsewhere" },
    });
  });

  it("closes the form on Cancel without sending", async () => {
    const fake = open();
    await userEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Snooze" })).toBeNull();
    expect(POSTS(fake)).toHaveLength(0);
  });

  it("shows a server refusal in the form and keeps what was typed", async () => {
    const fake = open();
    const original = fake.fetch;
    fake.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        return new Response(
          JSON.stringify({ error: { code: "unreachable", message: "record store unreachable" } }),
          { status: 503, headers: { "content-type": "application/json" } },
        );
      }
      return original(input, init);
    }) as typeof fetch;
    vi.stubGlobal("fetch", fake.fetch);
    await userEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
    const form = screen.getByRole("form", { name: "Dismiss" });
    await userEvent.type(within(form).getByLabelText("Reason"), "Known");
    await userEvent.click(within(form).getByRole("button", { name: "Confirm" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(
      /record store unreachable/,
    );
    expect((within(form).getByLabelText("Reason") as HTMLTextAreaElement).value).toBe("Known");
  });
});

describe("Show and Undo", () => {
  const hide = (fake: FakeInbox) => {
    const at = NOW.toISOString();
    const actor = {
      kind: "operator",
      subject: "demo-operator",
      issuer: "https://issuer.example.internal",
    } as const;
    fake.dispositions.set(NO_BACKUP_ITEM.id, {
      kind: "snooze",
      reason: "Next maintenance window",
      until: "2026-12-14T09:00:00.000Z",
      at,
      actor,
    });
    fake.dispositions.set(PLAN_ITEM.id, {
      kind: "dismiss",
      reason: "Duplicate of another plan",
      until: null,
      at,
      actor,
    });
  };

  it("counts hidden items in the foot line, and lists them with their end time or reason on Show", async () => {
    const fake = createFakeInbox();
    hide(fake);
    mount("/inbox", fake);
    expect(await screen.findByText(/2 items need you/)).toBeTruthy();
    expect(screen.getByText("1 snoozed · 1 dismissed this week")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();

    const show = screen.getByRole("button", { name: "Show" });
    expect(show.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(show);
    expect(show.getAttribute("aria-expanded")).toBe("true");
    const hidden = screen.getByRole("region", { name: "Snoozed and dismissed" });
    expect(within(hidden).getByText(NO_BACKUP_ITEM.title)).toBeTruthy();
    expect(within(hidden).getByText(/Snoozed until/)).toBeTruthy();
    expect(within(hidden).getByText(/Next maintenance window/)).toBeTruthy();
    expect(within(hidden).getByText(PLAN_ITEM.title)).toBeTruthy();
    expect(within(hidden).getByText(/Dismissed/)).toBeTruthy();
    expect(within(hidden).getByText(/Duplicate of another plan/)).toBeTruthy();
    expect(within(hidden).getAllByRole("button", { name: /^Undo/ })).toHaveLength(2);
  });

  it("restores an item with Undo: one POST, the item returns to its group, the count follows", async () => {
    const fake = createFakeInbox();
    hide(fake);
    mount("/inbox", fake);
    await userEvent.click(await screen.findByRole("button", { name: "Show" }));
    const hidden = screen.getByRole("region", { name: "Snoozed and dismissed" });
    await userEvent.click(
      within(hidden).getByRole("button", { name: `Undo ${NO_BACKUP_ITEM.title}` }),
    );
    expect(await screen.findByText(/3 items need you/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "This week, 2 items" })).toBeTruthy();
    const posts = POSTS(fake);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      url: `/api/inbox/${encodeURIComponent(NO_BACKUP_ITEM.id)}/undo`,
      csrf: "tok-1",
    });
  });

  it("shows a hidden item opened directly with what hid it, and an Undo", async () => {
    const fake = createFakeInbox();
    hide(fake);
    mount(`/inbox/${encodeURIComponent(NO_BACKUP_ITEM.id)}`, fake);
    const detail = await screen.findByRole("article", { name: NO_BACKUP_ITEM.title });
    expect(within(detail).getByText(/Snoozed until/)).toBeTruthy();
    await userEvent.click(within(detail).getByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/3 items need you/)).toBeTruthy();
    expect(within(detail).queryByText(/Snoozed until/)).toBeNull();
  });

  it("shows no foot line when nothing is hidden", async () => {
    mount("/inbox", createFakeInbox());
    await screen.findByText(/4 items need you/);
    expect(screen.queryByRole("button", { name: "Show" })).toBeNull();
  });
});

describe("Route views", () => {
  it("describes the list as 'Inbox' and an item as 'Inbox · <title>' for the assistant panel", async () => {
    const fake = createFakeInbox();
    const { router } = mount("/inbox", fake);
    await screen.findByText(/4 items need you/);
    expect(probe.api.view.name).toBe("Inbox");
    await act(async () => {
      await router.navigate(inboxItemPath(FAILED_ITEM.id));
    });
    await screen.findByRole("article", { name: FAILED_ITEM.title });
    expect(probe.api.view.name).toBe(`Inbox · ${FAILED_ITEM.title}`);
  });
});

describe("Inbox UI intents (spec 042)", () => {
  afterEach(() => {
    resetUiIntents();
    setAssistSelection(null);
  });
  const linkCount = () => document.querySelectorAll("[data-slot=inbox-list] ol a").length;

  it("filters by group, says so, and Clear filter restores the list", async () => {
    mount("/inbox", createFakeInbox());
    await screen.findByRole("heading", { level: 1, name: "Inbox" });
    await act(async () => {}); // flush the passive effect that registers the page's intent handlers
    const all = linkCount();
    act(() =>
      applyUiIntent("t1", {
        callId: "c",
        intent: "filter",
        input: { field: "group", value: "cannot-wait" },
      }),
    );
    await waitFor(() => expect(linkCount()).toBeLessThan(all));
    expect(screen.queryByRole("heading", { name: /This week/ })).toBeNull();
    expect(document.querySelector("[data-slot=assist-line]")?.textContent).toContain("cannot-wait");
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(linkCount()).toBe(all);
  });

  it("selects an item without opening it, marks it, and clears on Clear selection", async () => {
    const { router } = mount("/inbox", createFakeInbox());
    await screen.findByRole("heading", { level: 1, name: "Inbox" });
    await act(async () => {}); // flush the passive effect that registers the page's intent handlers
    act(() =>
      applyUiIntent("t2", { callId: "c", intent: "select", input: { ids: [FAILED_ITEM.id] } }),
    );
    await waitFor(() => expect(document.querySelectorAll("[data-picked]")).toHaveLength(1));
    expect(router.state.location.pathname).toBe("/inbox");
    await waitFor(() => expect(probe.api.selection?.label).toBe(`item: ${FAILED_ITEM.title}`));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    await waitFor(() => expect(document.querySelectorAll("[data-picked]")).toHaveLength(0));
    expect(probe.api.selection).toBeNull();
  });

  it("refuses an item that is not in the list", async () => {
    mount("/inbox", createFakeInbox());
    await screen.findByRole("heading", { level: 1, name: "Inbox" });
    await act(async () => {}); // flush the passive effect that registers the page's intent handlers
    act(() =>
      applyUiIntent("t3", { callId: "c", intent: "select", input: { ids: ["nope:nope"] } }),
    );
    expect(document.querySelectorAll("[data-picked]")).toHaveLength(0);
  });
});
