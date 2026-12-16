// Spec 032, T009: the entity frame (SPEC 7.2, additions 4.1): breadcrumb, kind icon, mono name,
// pills, actions, and the tab list with roving focus; under 700 px a "Section: <tab>" menu button.
import { DropdownMenuItem } from "@infra-plane/ui/components/ui/dropdown-menu";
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

describe("EntityFrame brief (spec 142)", () => {
  function renderBrief(extra: Partial<React.ComponentProps<typeof EntityFrame>> = {}) {
    return render(
      <MemoryRouter initialEntries={["/estate/vms/9001"]}>
        <EntityFrame
          kind="vm"
          base="/estate/vms/9001"
          shown={["overview"]}
          breadcrumb={[{ label: "Estate", to: "/estate" }]}
          name="vm-example-01"
          pills={<span>running</span>}
          sentence="Running on node-example-01 for 12 days."
          facts={[
            { label: "CPU", value: "12%", note: "of 4 cores", bar: { value: 12, max: 100 } },
            { label: "Memory", value: "97%", bar: { value: 97, max: 100, warn: true } },
            { label: "Disk", value: "38 of 64 GB", bar: { value: 38, max: 64 } },
            { label: "Fourth", value: "ignored" },
          ]}
          details={[
            { label: "VMID", value: "9001" },
            { label: "Uptime", value: "12 d 4 h" },
          ]}
          {...extra}
        />
      </MemoryRouter>,
    );
  }

  it("shows the sentence and at most three facts, each with its words beside the bar", () => {
    renderBrief();
    expect(screen.getByText("Running on node-example-01 for 12 days.")).toBeTruthy();
    const facts = within(document.querySelector("[data-slot=head-facts]") as HTMLElement);
    expect(facts.getAllByRole("term").map((t) => t.textContent)).toEqual(["CPU", "Memory", "Disk"]);
    expect(facts.getByText("12%").parentElement?.textContent).toBe("12% of 4 cores");
    const bars = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=fact-bar]"));
    expect(bars).toHaveLength(3);
    expect(bars.every((b) => b.getAttribute("aria-hidden") === "true")).toBe(true);
    const fill = (i: number) =>
      (bars[i]?.firstElementChild as HTMLElement | undefined)?.style.width;
    expect(fill(0)).toBe("12%");
    expect(fill(2)).toBe("59%");
  });

  it("keeps identifiers behind a closed Details disclosure", () => {
    renderBrief();
    const details = document.querySelector("[data-slot=head-details]") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(within(details).getByText("Details")).toBeTruthy();
    expect(within(details).getByText("VMID")).toBeTruthy();
    expect(within(details).getByText("12 d 4 h")).toBeTruthy();
  });

  it("shows the lock as a pill only when there is one", () => {
    const { unmount } = renderBrief();
    expect(screen.queryByText(/locked/i)).toBeNull();
    unmount();
    renderBrief({ lock: "backup" });
    expect(screen.getByText(/locked/i)).toBeTruthy();
  });

  it("puts the primary button and an Actions menu in the head, and shows no menu without items", async () => {
    const { unmount } = renderBrief();
    expect(screen.queryByRole("button", { name: /Actions for/ })).toBeNull();
    unmount();
    renderBrief({
      primary: <button type="button">Console</button>,
      menu: <DropdownMenuItem>Reboot</DropdownMenuItem>,
    });
    expect(screen.getByRole("button", { name: "Console" })).toBeTruthy();
    expect(screen.queryByRole("menuitem")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Actions for vm-example-01" }));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual(["Reboot"]);
  });

  it("renders the Needs you slot under the head", () => {
    renderBrief({ needsYou: <p>Needs you slot</p> });
    expect(screen.getByText("Needs you slot")).toBeTruthy();
  });
});
