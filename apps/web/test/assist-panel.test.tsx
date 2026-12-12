// Spec 042 T008: the panel reads the deepest route's profile, shows "Tools here", sends the
// profile id and ids with each turn, and offers "Leave this view out" and the selection chip.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistIdFromMatches,
  buildAssistContext,
  resetAssistProfiles,
  suggestionsForProfile,
} from "../app/lib/assist";
import { setAssistSelection } from "../app/lib/assist-selection";
import { resetSession } from "../app/lib/qa-session";
import { setupProfiles, stubAssistFetch } from "./assist-profile-harness";
import { stubWidth } from "./assistant-harness";

beforeEach(() => {
  stubWidth(1440);
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetSession();
  resetAssistProfiles();
  setAssistSelection(null);
});

const panel = () => screen.getByRole("complementary", { name: "Assistant" });
const openPanel = async () => {
  await userEvent.click(await screen.findByRole("button", { name: /^Assistant/ }));
};
const bar = () => panel().querySelector("[data-slot=context-bar]") as HTMLElement;

describe("profile ids and context", () => {
  it("sends no ids from the Secrets page (spec 057)", () => {
    expect(
      buildAssistContext({
        profileId: "secrets",
        params: {},
        search: "?x=1",
        selectedItemId: null,
      }),
    ).toEqual({ profileId: "secrets", context: {} });
  });

  it("sends no ids from the Drift report (spec 056)", () => {
    expect(
      buildAssistContext({
        profileId: "estate.drift",
        params: {},
        search: "?x=1",
        selectedItemId: null,
      }),
    ).toEqual({ profileId: "estate.drift", context: {} });
  });

  it("sends the entity's key from a Changes tab, and names the entity in the why-chip (spec 070)", () => {
    const at = (params: Record<string, string>) =>
      buildAssistContext({
        profileId: "estate.changes",
        params,
        search: "",
        selectedItemId: null,
      });
    expect(at({ vmid: "9001" })).toEqual({
      profileId: "estate.changes",
      context: { entity: "vm:9001" },
    });
    expect(at({ node: "node-a" }).context).toEqual({ entity: "node:node-a" });
    expect(at({})).toEqual({ profileId: "base", context: {} });
    const view = {
      id: "estate.changes",
      suggestions: [{ prompt: "Why is {subject} configured like this?", effect: "read" }],
    } as never;
    expect(suggestionsForProfile("estate.changes", view, [], "demo-web")).toEqual([
      { text: "Why is demo-web configured like this?", effect: "read" },
    ]);
  });

  it("takes the deepest match that declares a profile, base when none does", () => {
    expect(
      assistIdFromMatches([{ handle: { assist: "estate.vm" } }, { handle: { view: 1 } }]),
    ).toBe("estate.vm");
    expect(
      assistIdFromMatches([{ handle: { assist: "inbox" } }, { handle: { assist: "inbox.item" } }]),
    ).toBe("inbox.item");
    expect(assistIdFromMatches([{ handle: {} }, {}])).toBe("base");
    expect(assistIdFromMatches([{ handle: { assist: "nonsense" } }])).toBe("base");
  });

  it("builds ids only, and falls back to base for an address the server would refuse", () => {
    const at = (
      profileId: Parameters<typeof buildAssistContext>[0]["profileId"],
      params = {},
      search = "",
    ) => buildAssistContext({ profileId, params, search, selectedItemId: null });
    expect(at("estate.vm", { vmid: "9001" })).toEqual({
      profileId: "estate.vm",
      context: { vmid: 9001 },
    });
    expect(at("estate.vm", { vmid: "abc" })).toEqual({ profileId: "base", context: {} });
    expect(at("inbox.item", { item: "backup:vm-example-01" }).context).toEqual({
      itemId: "backup:vm-example-01",
    });
    expect(at("plans.plan", { id: "plan-1" }).context).toEqual({ planId: "plan-1" });
    expect(at("timeline", {}, "?entity=vm:101&kind=backup.run&kind=nope").context).toEqual({
      entity: "vm:101",
      kinds: ["backup.run"],
    });
    expect(at("timeline", {}, "?entity=not%20valid").context).toEqual({});
    expect(
      buildAssistContext({ profileId: "inbox", params: {}, search: "", selectedItemId: "x:y" })
        .context,
    ).toEqual({
      itemId: "x:y",
    });
  });
});

describe("context bar with a profile", () => {
  it("counts the view's tools, and expands to Tools here with marks, kinds, id and limit", async () => {
    stubAssistFetch();
    setupProfiles("/estate/vms/9001");
    await openPanel();
    await waitFor(() => expect(bar().textContent).toContain("5 tools"));
    await userEvent.click(within(bar()).getByRole("button", { name: /vm-example-01/ }));
    const detail = bar().querySelector("[data-slot=context-detail]") as HTMLElement;
    expect(within(detail).getByRole("heading", { name: "Tools here" })).toBeTruthy();
    expect(within(detail).getByRole("heading", { name: "This view puts first" })).toBeTruthy();
    expect(within(detail).getByRole("heading", { name: "Base set" })).toBeTruthy();
    expect(within(detail).getByText("list_snapshots")).toBeTruthy();
    expect(detail.querySelector("[data-slot=profile-id]")?.textContent).toContain("estate.vm");
    expect(detail.querySelector("[data-slot=profile-count]")?.textContent).toBe(
      "5 tools, a turn sees up to 15",
    );
    expect(detail.querySelector("[data-slot=context-sent]")?.textContent).toContain('"vmid":9001');
    expect(within(detail).getByText("Only the operator approves a plan.")).toBeTruthy();
    // ui.navigate carries the "this view" mark; reads carry none.
    const nav = [...detail.querySelectorAll("[data-slot=tool-li]")].find((li) =>
      li.textContent?.includes("ui.navigate"),
    );
    expect(nav?.querySelector("[data-slot=effect-mark]")?.getAttribute("data-effect")).toBe("ui");
    const get = [...detail.querySelectorAll("[data-slot=tool-li]")].find((li) =>
      li.textContent?.includes("get_vm"),
    );
    expect(get?.querySelector("[data-slot=effect-mark]")).toBeNull();
  });

  it("lists the plan kinds beside plan_change on the Inbox, with the Inbox's own tools", async () => {
    stubAssistFetch();
    setupProfiles("/inbox");
    await openPanel();
    await waitFor(() => expect(bar().textContent).toContain("10 tools"));
    await userEvent.click(within(bar()).getAllByRole("button")[0] as HTMLElement);
    expect(within(bar()).getByText("inbox_snooze")).toBeTruthy();
    expect(bar().querySelector("[data-slot=plan-kinds]")?.textContent).toBe("vm.backup");
  });

  it("says base tools on a route with no profile, with no Leave this view out", async () => {
    stubAssistFetch();
    setupProfiles("/estate");
    await openPanel();
    expect(bar().textContent).toContain("base tools");
    await userEvent.click(within(bar()).getAllByRole("button")[0] as HTMLElement);
    expect(within(bar()).queryByText("Leave this view out")).toBeNull();
  });

  it("says so when the tool list cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    setupProfiles("/inbox");
    await openPanel();
    await waitFor(() => expect(bar().textContent).toContain("Tools unavailable"));
  });
});

describe("suggestions", () => {
  it("fill Here I can with the profile's prompts and their marks", async () => {
    stubAssistFetch();
    setupProfiles("/inbox");
    await openPanel();
    const card = await waitFor(() => {
      const c = panel().querySelector("[data-slot=here-i-can]") as HTMLElement;
      expect(within(c).getByText("Show only the backup items")).toBeTruthy();
      return c;
    });
    const chips = [...card.querySelectorAll("[data-slot=suggestion-chip]")];
    expect(chips.map((c) => c.getAttribute("data-effect"))).toEqual([
      "read",
      "ui",
      "record",
      "change",
    ]);
    expect(chips[2]?.textContent).toContain("asks first");
    expect(chips[3]?.textContent).toContain("makes a plan");
    expect(chips[0]?.querySelector("[data-slot=effect-mark]")).toBeNull();
  });
});

describe("what a turn carries", () => {
  it("sends the profile id and the ids, never facts", async () => {
    const { posts } = stubAssistFetch();
    setupProfiles("/estate/vms/9001");
    await openPanel();
    await userEvent.type(screen.getByLabelText("Ask the assistant"), "Explain?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      question: "Explain?",
      profileId: "estate.vm",
      context: { vmid: 9001 },
    });
  });

  it("sends leftOut, base context and the view's profile after Leave this view out, until the page changes", async () => {
    const { posts } = stubAssistFetch();
    const { router } = setupProfiles("/estate/vms/9001");
    await openPanel();
    await waitFor(() => expect(bar().textContent).toContain("5 tools"));
    await userEvent.click(within(bar()).getAllByRole("button")[0] as HTMLElement);
    await userEvent.click(within(bar()).getByRole("button", { name: "Leave this view out" }));
    expect(bar().querySelector("[data-slot=context-sent]")?.textContent).toContain("none");
    const chip = panel().querySelector("[data-fallback]") as HTMLElement;
    expect(chip.textContent).toContain("whole realm, not this view");

    await userEvent.type(screen.getByLabelText("Ask the assistant"), "Anything?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      question: "Anything?",
      profileId: "estate.vm",
      context: {},
      leftOut: true,
    });

    // "Send this view again" brings it back; a page change also ends it.
    await userEvent.click(
      within(panel()).getByRole("button", { name: "Send this view with the question again" }),
    );
    expect(panel().querySelector("[data-fallback]")).toBeNull();
    await userEvent.click(within(bar()).getByRole("button", { name: "Leave this view out" }));
    await act(async () => router.navigate("/inbox"));
    expect(panel().querySelector("[data-fallback]")).toBeNull();
  });

  it("shows the selection as a removable chip and sends it as an id", async () => {
    const { posts } = stubAssistFetch();
    setupProfiles("/inbox");
    await openPanel();
    await act(async () =>
      setAssistSelection({
        owner: "inbox",
        id: "backup:vm-example-01",
        label: "item: Backup overdue",
      }),
    );
    const chip = within(panel()).getByText("item: Backup overdue");
    expect(chip).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Ask the assistant"), "Why?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({
      profileId: "inbox",
      context: { itemId: "backup:vm-example-01" },
    });
    await userEvent.click(
      within(panel()).getByRole("button", { name: "Remove item: Backup overdue from the context" }),
    );
    expect(within(panel()).queryByText("item: Backup overdue")).toBeNull();
  });

  it("sends no view at all from a route with no profile except base", async () => {
    const { posts } = stubAssistFetch();
    setupProfiles("/estate");
    await openPanel();
    await userEvent.type(screen.getByLabelText("Ask the assistant"), "Hello?");
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ question: "Hello?", profileId: "base", context: {} });
  });
});
