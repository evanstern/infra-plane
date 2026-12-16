// Spec 142 T002: "Needs you" lists the entity's open Inbox items and is absent when there are none.
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NeedsYou } from "../app/components/needs-you";
import { loadNeedsYou } from "../app/lib/needs-you";
import { FAILED_ITEM, NOW, PLAN_ITEM } from "./inbox-fixture";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("NeedsYou", () => {
  it("is absent when there are no items", () => {
    wrap(<NeedsYou items={[]} nowMs={NOW.getTime()} />);
    expect(screen.queryByText("Needs you")).toBeNull();
    expect(document.querySelector("[data-slot=needs-you]")).toBeNull();
  });

  it("lists each item as a title and one fact, linking into the Inbox item", () => {
    wrap(<NeedsYou items={[PLAN_ITEM, FAILED_ITEM]} nowMs={NOW.getTime()} />);
    const section = within(screen.getByRole("region", { name: "Needs you" }));
    const link = section.getByRole("link", { name: PLAN_ITEM.title });
    expect(link.getAttribute("href")).toBe(`/inbox/${encodeURIComponent(PLAN_ITEM.id)}`);
    expect(section.getByText("1h 15m waiting")).toBeTruthy();
    expect(section.getAllByRole("listitem")).toHaveLength(2);
  });

  it("lists three and links to the Inbox for the rest", () => {
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...PLAN_ITEM, id: `plan.pending:p${n}` }));
    wrap(<NeedsYou items={many} nowMs={NOW.getTime()} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "2 more in the Inbox" }).getAttribute("href")).toBe(
      "/inbox",
    );
  });
});

describe("NeedsYou image updates", () => {
  const update = {
    id: "reg/app@2",
    title: "Image update: reg/app 1 → 2",
    href: "/updates?update=x",
  };

  it("lists a known update after the items, linking to where it is acted on", () => {
    wrap(<NeedsYou items={[PLAN_ITEM]} updates={[update]} nowMs={NOW.getTime()} />);
    const section = within(screen.getByRole("region", { name: "Needs you" }));
    expect(section.getByRole("link", { name: update.title }).getAttribute("href")).toBe(
      update.href,
    );
  });

  it("does not list an update twice when the Inbox already has its item", () => {
    const item = { ...PLAN_ITEM, id: "image.update:reg/app@2", title: "reg/app 1 → 2" };
    wrap(<NeedsYou items={[item]} updates={[update]} nowMs={NOW.getTime()} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: update.title })).toBeNull();
  });
});

describe("loadNeedsYou", () => {
  const list = (items: unknown[]) => ({
    groups: [
      { group: "cannot-wait", items },
      { group: "this-week", items: [] },
      { group: "when-you-can", items: [] },
    ],
    counts: { total: items.length, "cannot-wait": items.length, "this-week": 0, "when-you-can": 0 },
    hidden: { snoozed: [], dismissed: [], dismissedThisWeek: 0 },
  });

  it("asks the Inbox for the entity and flattens the groups", async () => {
    const fetchFn = vi.fn(async () => Response.json(list([PLAN_ITEM])));
    vi.stubGlobal("fetch", fetchFn);
    const items = await loadNeedsYou("vm:9001");
    expect(items.map((i) => i.id)).toEqual([PLAN_ITEM.id]);
    const first = fetchFn.mock.calls[0] as unknown as [string | Request | URL];
    expect(String(first[0] instanceof Request ? first[0].url : first[0])).toContain(
      "/api/inbox?entity=vm%3A9001",
    );
  });

  it("shows nothing when the read fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    expect(await loadNeedsYou("vm:9001")).toEqual([]);
  });

  it("lists known image updates after the items, sharing the limit", () => {
    const updates = [
      { id: "u1", title: "Image update: web 1.2 → 1.3", href: "/updates?update=u1" },
    ];
    wrap(<NeedsYou items={[PLAN_ITEM]} updates={updates} nowMs={NOW.getTime()} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(
      screen.getByRole("link", { name: "Image update: web 1.2 → 1.3" }).getAttribute("href"),
    ).toBe("/updates?update=u1");
  });

  it("shows when there are only updates", () => {
    wrap(
      <NeedsYou
        items={[]}
        updates={[{ id: "u1", title: "Image update: a 1 → 2", href: "/updates?update=u1" }]}
        nowMs={NOW.getTime()}
      />,
    );
    expect(screen.getByRole("region", { name: "Needs you" })).toBeTruthy();
  });
});
