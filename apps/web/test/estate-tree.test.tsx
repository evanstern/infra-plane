// Spec 032, T009: the estate tree and its drawer (SPEC 5.5). A WAI-ARIA tree: arrow keys move and
// expand, Enter opens, the current entity carries aria-current, and a row shows its top flag.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EstateTree } from "../app/components/shell/estate-tree";
import { TreeDrawer } from "../app/components/shell/tree-drawer";
import type { TreeNode } from "../app/lib/tree";

afterEach(cleanup);

const vm = (vmid: number, name: string, flag: TreeNode["flag"] = null): TreeNode => ({
  id: `vm:${vmid}`,
  kind: "vm",
  name,
  to: `/estate/vms/${vmid}`,
  flag,
  children: [],
});

const tree: TreeNode = {
  id: "realm",
  kind: "realm",
  name: "Estate",
  to: "/estate",
  flag: { family: "Backup flag", state: "no-backup" },
  children: [
    {
      id: "node:node-example-01",
      kind: "node",
      name: "node-example-01",
      to: "/estate/nodes/node-example-01",
      flag: { family: "Backup flag", state: "no-backup" },
      children: [
        vm(101, "vm-example-01"),
        vm(102, "vm-example-02", { family: "Backup flag", state: "no-backup" }),
      ],
    },
    {
      id: "node:node-example-02",
      kind: "node",
      name: "node-example-02",
      to: "/estate/nodes/node-example-02",
      flag: null,
      children: [vm(201, "vm-example-03")],
    },
  ],
};

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderTree(path = "/estate", onNavigate?: () => void) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <EstateTree tree={tree} onNavigate={onNavigate} />
      <Where />
    </MemoryRouter>,
  );
}

const item = (name: string) => screen.getByRole("treeitem", { name: new RegExp(`^${name}`) });

describe("EstateTree", () => {
  it("is a tree of realm, nodes and VMs with levels", () => {
    renderTree();
    expect(screen.getByRole("tree", { name: "Estate" })).toBeTruthy();
    expect(item("Estate").getAttribute("aria-level")).toBe("1");
    expect(item("node-example-01").getAttribute("aria-level")).toBe("2");
    expect(item("vm-example-01").getAttribute("aria-level")).toBe("3");
    expect(item("node-example-01").getAttribute("aria-expanded")).toBe("true");
  });

  it("shows the top flag as a pill and none where there is no flag", () => {
    renderTree();
    expect(within(item("vm-example-02")).getAllByText("no backup").length).toBeGreaterThan(0);
    expect(item("vm-example-01").getAttribute("aria-label")).toBe("vm-example-01");
    expect(item("vm-example-02").getAttribute("aria-label")).toBe("vm-example-02, no backup");
  });

  it("marks the current entity with aria-current, also on one of its tabs", () => {
    renderTree("/estate/vms/102/backups");
    expect(item("vm-example-02").getAttribute("aria-current")).toBe("page");
    expect(item("vm-example-01").getAttribute("aria-current")).toBeNull();
    expect(item("Estate").getAttribute("aria-current")).toBeNull();
  });

  it("marks the realm on the Estate page itself", () => {
    renderTree("/estate");
    expect(item("Estate").getAttribute("aria-current")).toBe("page");
  });

  it("puts only one row in the tab order, the current one", () => {
    renderTree("/estate/vms/102");
    const rows = screen.getAllByRole("treeitem");
    expect(rows.filter((r) => r.getAttribute("tabindex") === "0")).toEqual([item("vm-example-02")]);
  });

  it("moves focus with the arrow keys, Home and End over the visible rows", async () => {
    renderTree("/estate");
    item("Estate").focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(item("node-example-01"));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(item("vm-example-01"));
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(item("node-example-01"));
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(item("vm-example-03"));
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(item("Estate"));
  });

  it("collapses with ArrowLeft, expands with ArrowRight, and steps to the parent and the first child", async () => {
    renderTree("/estate");
    item("node-example-01").focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(item("node-example-01").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("treeitem", { name: /^vm-example-01/ })).toBeNull();
    await userEvent.keyboard("{ArrowRight}");
    expect(item("node-example-01").getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(item("vm-example-01"));
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(item("node-example-01"));
  });

  it("opens the row with Enter", async () => {
    const onNavigate = vi.fn();
    renderTree("/estate", onNavigate);
    item("vm-example-03").focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByTestId("where").textContent).toBe("/estate/vms/201");
    expect(onNavigate).toHaveBeenCalled();
  });

  it("opens a row on click", async () => {
    renderTree("/estate");
    await userEvent.click(
      within(item("node-example-02")).getByRole("link", { name: "node-example-02" }),
    );
    expect(screen.getByTestId("where").textContent).toBe("/estate/nodes/node-example-02");
  });
});

describe("TreeDrawer", () => {
  function renderDrawer() {
    return render(
      <MemoryRouter initialEntries={["/estate"]}>
        <TreeDrawer tree={tree} open onOpenChange={() => {}} />
        <Where />
      </MemoryRouter>,
    );
  }

  it("has a heading, a close button and the tree", async () => {
    renderDrawer();
    const dialog = await screen.findByRole("dialog", { name: "Estate" });
    expect(within(dialog).getByRole("button", { name: "Close Estate" })).toBeTruthy();
    expect(within(dialog).getByRole("tree")).toBeTruthy();
  });

  it("closes on a choice", async () => {
    const onOpenChange = vi.fn();
    render(
      <MemoryRouter initialEntries={["/estate"]}>
        <TreeDrawer tree={tree} open onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Estate" });
    await userEvent.click(within(dialog).getByRole("link", { name: "vm-example-03" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("closes on Escape", async () => {
    const onOpenChange = vi.fn();
    render(
      <MemoryRouter initialEntries={["/estate"]}>
        <TreeDrawer tree={tree} open onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );
    await screen.findByRole("dialog", { name: "Estate" });
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

// Spec 044, T018: the stack level, and the Hosts group for hosts with no VM.
describe("EstateTree: stacks", () => {
  const stack = (name: string, flag: TreeNode["flag"] = null): TreeNode => ({
    id: `stack:${name}`,
    kind: "stack",
    name,
    to: `/estate/stacks/${encodeURIComponent(`docker-example-01/${name}`)}`,
    flag,
    children: [],
  });
  const stopped: TreeNode["flag"] = { family: "VM", state: "stopped", declared: true };
  const withStacks: TreeNode = {
    id: "realm",
    kind: "realm",
    name: "Estate",
    to: "/estate",
    flag: stopped,
    children: [
      {
        id: "node:node-example-01",
        kind: "node",
        name: "node-example-01",
        to: "/estate/nodes/node-example-01",
        flag: stopped,
        children: [
          { ...vm(101, "vm-example-01", stopped), children: [stack("demo-shop", stopped)] },
        ],
      },
      {
        id: "group:hosts",
        kind: "group",
        name: "Hosts",
        to: "/estate",
        flag: null,
        children: [stack("demo-wiki")],
      },
    ],
  };

  function renderStacks(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <EstateTree tree={withStacks} />
      </MemoryRouter>,
    );
  }

  it("shows a stack under its VM at level 4 with its flag, and the Hosts group", () => {
    renderStacks("/estate");
    expect(item("demo-shop").getAttribute("aria-level")).toBe("4");
    expect(item("demo-shop").getAttribute("aria-label")).toBe("demo-shop, stopped");
    expect(item("Hosts").getAttribute("aria-level")).toBe("2");
    expect(item("demo-wiki").getAttribute("aria-level")).toBe("3");
  });

  it("marks the stack current on its Logs tab, by its encoded address, and never the Hosts group", () => {
    renderStacks("/estate/stacks/docker-example-01%2Fdemo-shop/logs");
    expect(item("demo-shop").getAttribute("aria-current")).toBe("page");
    expect(item("Hosts").getAttribute("aria-current")).toBeNull();
    expect(item("Estate").getAttribute("aria-current")).toBeNull();
  });

  it("keeps a row's flag on the same line: no wrapping, and the name truncates with its full text in a title", () => {
    renderStacks("/estate");
    const row = item("demo-shop").firstElementChild as HTMLElement;
    expect(row.className).not.toContain("flex-wrap");
    const link = row.querySelector("a") as HTMLElement;
    expect(link.className).toContain("truncate");
    expect(link.className).toContain("min-w-0");
    expect(link.getAttribute("title")).toBe("demo-shop");
    expect((link.nextElementSibling as HTMLElement).className).toContain("shrink-0");
  });
});
