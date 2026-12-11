// Spec 032, T009: the entity frame (SPEC 7.2, additions 4.1): breadcrumb, kind icon, mono name,
// pills, actions, and the tab list with roving focus; under 700 px a "Section: <tab>" menu button.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { EntityFrame } from "../app/components/shell/entity-frame";

afterEach(cleanup);

function renderFrame(path: string, shown: string[]) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <EntityFrame
        kind="vm"
        base="/estate/vms/9001"
        shown={shown}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          { label: "node-example-01", to: "/estate/nodes/node-example-01" },
        ]}
        name="vm-example-01"
        pills={<span>running</span>}
        actions={<button type="button">Shut down</button>}
      />
    </MemoryRouter>,
  );
}

const tabsNav = () => screen.getByRole("navigation", { name: "Tabs" });
const tabs = () => within(tabsNav()).getAllByRole("link");

describe("EntityFrame header", () => {
  it("shows the breadcrumb, the name as the page heading, the pills and the actions", () => {
    renderFrame("/estate/vms/9001", ["overview", "backups", "snapshots"]);
    const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(crumbs.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([
      "/estate",
      "/estate/nodes/node-example-01",
    ]);
    const heading = screen.getByRole("heading", { level: 1, name: "vm-example-01" });
    expect(heading.className).toContain("mono");
    expect(screen.getByText("running")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Shut down" })).toBeTruthy();
  });

  it("has a Tree button, shown by CSS only under 1000 px", () => {
    renderFrame("/estate/vms/9001", ["overview"]);
    expect(screen.getByRole("button", { name: "Tree" })).toBeTruthy();
  });
});

describe("EntityFrame tabs", () => {
  it("lists the tabs in the registry's order, one address each", () => {
    renderFrame("/estate/vms/9001", ["snapshots", "backups", "overview"]);
    expect(tabs().map((t) => t.textContent)).toEqual(["Overview", "Backups", "Snapshots"]);
    expect(tabs().map((t) => t.getAttribute("href"))).toEqual([
      "/estate/vms/9001",
      "/estate/vms/9001/backups",
      "/estate/vms/9001/snapshots",
    ]);
  });

  it("hides a tab the entity has nothing to show on", () => {
    renderFrame("/estate/vms/9001", ["overview", "snapshots"]);
    expect(tabs().map((t) => t.textContent)).toEqual(["Overview", "Snapshots"]);
  });

  it("marks the current tab and gives only it a place in the tab order", () => {
    renderFrame("/estate/vms/9001/backups", ["overview", "backups", "snapshots"]);
    const all = tabs();
    expect(all.map((t) => t.getAttribute("aria-current"))).toEqual([null, "page", null]);
    expect(all.map((t) => t.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
  });

  it("moves focus with the arrow keys, Home and End, wrapping at the ends", async () => {
    renderFrame("/estate/vms/9001", ["overview", "backups", "snapshots"]);
    const [overview, backups, snapshots] = tabs();
    overview?.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(backups);
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(snapshots);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(overview);
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(snapshots);
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(overview);
  });

  it("offers a menu button 'Section: <tab>' for narrow screens, with a radio item per tab", async () => {
    renderFrame("/estate/vms/9001/snapshots", ["overview", "backups", "snapshots"]);
    const button = screen.getByRole("button", { name: "Section: Snapshots" });
    await userEvent.click(button);
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["Overview", "Backups", "Snapshots"]);
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
  });
});
