// Spec 032, T009: the header (SPEC 5.1, 5.3, 5.4). The skip link comes first, the current section
// is marked, the Plans count is text with an accessible name, the user menu holds only built
// pages, and the slots reserved for later cards render nothing visible.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { Header } from "../app/components/shell/header";

afterEach(cleanup);

function renderHeader(path: string, planCount: number | null = 2) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Header displayName="Ada Operator" csrf="tok-1" theme="system" planCount={planCount} />
    </MemoryRouter>,
  );
}

describe("Header", () => {
  it("makes the skip link the first focusable element, pointing at the main region", async () => {
    renderHeader("/estate");
    await userEvent.tab();
    const active = document.activeElement as HTMLAnchorElement;
    expect(active.textContent).toBe("Skip to content");
    expect(active.getAttribute("href")).toBe("#main");
  });

  it("lists the available sections in order and marks the current one", () => {
    renderHeader("/estate/vms/9001/backups");
    const nav = screen.getByRole("navigation", { name: "Main" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/estate", "/plans", "/timeline"]);
    expect(within(nav).getByRole("link", { name: "Estate" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(links[1]?.getAttribute("aria-current")).toBeNull();
  });

  it("marks Plans on a plan page and nothing on a page that is not a section", () => {
    const { unmount } = renderHeader("/plans/urn:ip:plan:1");
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(
      within(nav)
        .getByRole("link", { name: /^Plans/ })
        .getAttribute("aria-current"),
    ).toBe("page");
    unmount();
    renderHeader("/audit");
    const other = screen.getByRole("navigation", { name: "Main" });
    for (const link of within(other).getAllByRole("link")) {
      expect(link.getAttribute("aria-current")).toBeNull();
    }
  });

  it("shows the Plans count as text with an accessible name that says what is counted", () => {
    renderHeader("/estate", 2);
    const nav = screen.getByRole("navigation", { name: "Main" });
    const link = within(nav).getByRole("link", { name: "Plans, 2 plans pending" });
    expect(link.textContent).toContain("Plans 2");
  });

  it("says plan in the singular for one", () => {
    renderHeader("/estate", 1);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Plans, 1 plan pending" })).toBeTruthy();
  });

  it("leaves the count out when it did not load, never showing 0", () => {
    renderHeader("/estate", null);
    const nav = screen.getByRole("navigation", { name: "Main" });
    const link = within(nav).getByRole("link", { name: "Plans" });
    expect(link.textContent).toBe("Plans");
  });

  it("opens the user menu from the operator's name with Audit, Agent keys, Settings and Sign out", async () => {
    renderHeader("/estate");
    await userEvent.click(screen.getByRole("button", { name: /Ada Operator/ }));
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Audit",
      "Agent keys",
      "Settings",
      "Sign out",
    ]);
    expect(within(menu).queryByText("Policy")).toBeNull();
    expect(within(menu).queryByText("Secrets")).toBeNull();
    const signOut = within(menu).getByRole("menuitem", { name: "Sign out" });
    const form = signOut.closest("form");
    expect(form?.getAttribute("action")).toBe("/auth/sign-out");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.querySelector<HTMLInputElement>('input[name="csrf"]')?.value).toBe("tok-1");
  });

  it("renders the command bar and Assistant slots empty", () => {
    const { container } = renderHeader("/estate");
    for (const slot of ["command-bar", "assistant"]) {
      const el = container.querySelector(`[data-slot="${slot}"]`);
      expect(el, slot).not.toBeNull();
      expect(el?.childElementCount).toBe(0);
      expect(el?.textContent).toBe("");
    }
  });

  it("collapses the links into one menu button labelled with the current section", async () => {
    renderHeader("/plans");
    const compact = screen.getByRole("navigation", { name: "Main (compact)" });
    const button = within(compact).getByRole("button");
    expect(button.textContent).toBe("Plans");
    await userEvent.click(button);
    const menu = await screen.findByRole("menu");
    // the menu's own rows carry the counts
    expect(within(menu).getByRole("menuitem", { name: "Plans, 2 plans pending" })).toBeTruthy();
    expect(within(menu).getByRole("menuitem", { name: "Estate" })).toBeTruthy();
  });

  it("labels the collapsed button More when no section is current", () => {
    renderHeader("/audit");
    const compact = screen.getByRole("navigation", { name: "Main (compact)" });
    expect(within(compact).getByRole("button").textContent).toBe("More");
  });

  it("holds the sections in a bottom tab bar for narrow screens", () => {
    renderHeader("/estate");
    const bottom = screen.getByRole("navigation", { name: "Sections" });
    expect(
      within(bottom)
        .getAllByRole("link")
        .map((l) => l.getAttribute("href")),
    ).toEqual(["/estate", "/plans", "/timeline"]);
    expect(within(bottom).getByRole("link", { name: "Estate" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });
});
