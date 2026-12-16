// Spec 156 (TASK-186): the entity tab bar: five tabs, a More menu, a dot only for attention.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { EntityTabBar } from "../app/components/shell/entity-tab-bar";
import type { TreeFlag } from "../app/lib/tree";

afterEach(cleanup);

const ALL = ["overview", "backups", "snapshots", "resources", "health", "changes", "logs", "docs"];

function renderBar(path: string, flags?: Record<string, TreeFlag>, shown: string[] = ALL) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <EntityTabBar kind="vm" base="/estate/vms/9001" shown={shown} flags={flags} />
    </MemoryRouter>,
  );
}

const nav = () => within(screen.getByRole("navigation", { name: "Tabs" }));
const moreButton = () => nav().getByRole("button", { name: /^More/ });

describe("EntityTabBar", () => {
  it("shows the five tabs and a More button holding the rest", async () => {
    renderBar("/estate/vms/9001");
    expect(
      nav()
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Overview", "Backups", "Snapshots", "Changes", "Health"]);
    await userEvent.click(moreButton());
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Resources", "Logs", "Docs"]);
    expect(
      items.map((i) => i.querySelector("a")?.getAttribute("href") ?? i.getAttribute("href")),
    ).toEqual(["/estate/vms/9001/resources", "/estate/vms/9001/logs", "/estate/vms/9001/docs"]);
  });

  it("reads 'More: <tab>' and is current when the current tab is under More", () => {
    renderBar("/estate/vms/9001/logs");
    const button = moreButton();
    expect(button.textContent).toContain("More: Logs");
    expect(button.getAttribute("aria-current")).toBe("page");
    expect(
      nav()
        .getAllByRole("link")
        .map((l) => l.getAttribute("aria-current")),
    ).toEqual([null, null, null, null, null]);
  });

  it("draws no More control when nothing is under More", () => {
    renderBar("/estate/vms/9001", undefined, ["overview", "backups"]);
    expect(nav().queryByRole("button")).toBeNull();
  });

  it("draws a dot only for a flag that needs attention", () => {
    renderBar("/estate/vms/9001", {
      health: { family: "Backup flag", state: "no-backup" },
      backups: { family: "Node", state: "online" },
    });
    const health = nav().getByRole("link", { name: /Health/ });
    expect(within(health).getByTitle("needs attention")).toBeTruthy();
    expect(within(health).getByText("needs attention")).toBeTruthy();
    const backups = nav().getByRole("link", { name: /Backups/ });
    expect(within(backups).queryByTitle("needs attention")).toBeNull();
    expect(moreButton().querySelector("[data-slot='attention-dot']")).toBeNull();
  });

  it("puts a dot on the More button when a More item needs attention", () => {
    renderBar("/estate/vms/9001", { logs: { family: "Backup flag", state: "no-backup" } });
    expect(moreButton().querySelector("[data-slot='attention-dot']")).not.toBeNull();
  });

  it("moves focus across the links and the More button", async () => {
    renderBar("/estate/vms/9001");
    const links = nav().getAllByRole("link");
    links[0]?.focus();
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(moreButton());
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(links[0]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(moreButton());
  });

  it("lists primary, then the More tabs in the narrow menu", async () => {
    renderBar("/estate/vms/9001/docs");
    await userEvent.click(screen.getByRole("button", { name: "Section: Docs" }));
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual([
      "Overview",
      "Backups",
      "Snapshots",
      "Changes",
      "Health",
      "Resources",
      "Logs",
      "Docs",
    ]);
    expect(within(menu).getByRole("separator")).toBeTruthy();
  });
});
