// Spec 143: the plan page's order (head, brief, facts, buttons, tabs), the tabs, the hash that
// selects one, steps one line each opening in place, the fallback without a brief, and the
// destructive layout.
import type { PlanDetailView } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanCard } from "../src/components/ds/plan-card";
import { planApplied, planBackup, planReboot, planRollback } from "../src/lib/fixtures";
import { openTab } from "./open-tab";

const NOW = Date.parse("2026-12-09T12:05:00Z");

const brief = {
  title: "Restore drill of demo-web",
  sentence: "Restores the newest backup of demo-web into a temporary VM and checks that it boots.",
  facts: [
    {
      label: "Backup",
      value: "Tue 8 Dec, 02:00 · 18.4 GB",
      detail: "vzdump-qemu-9001-demo.vma.zst on demo-backup-store",
    },
    { label: "Restores into", value: "Temporary VM 9901" },
    { label: "Touches", value: "Nothing on demo-web" },
  ],
};

const render_ = (plan: unknown, props: Partial<React.ComponentProps<typeof PlanCard>> = {}) =>
  render(
    <MemoryRouter>
      <PlanCard plan={plan as PlanDetailView} nowMs={NOW} {...props} />
    </MemoryRouter>,
  );

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

const before = (a: Node, b: Node) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("PlanCard with a brief", () => {
  const plan = { ...planReboot, brief };

  it("shows the sentence, then the facts with fine print, then the buttons, then the tabs", () => {
    render_(plan, { onApprove: vi.fn() });
    const sentence = screen.getByText(brief.sentence);
    const facts = document.querySelector("[data-slot=brief-facts]") as HTMLElement;
    const approve = screen.getByRole("button", { name: /^Approve/ });
    const tablist = screen.getByRole("tablist", { name: "Plan detail" });
    expect(before(sentence, facts)).toBe(true);
    expect(before(facts, approve)).toBe(true);
    expect(before(approve, tablist)).toBe(true);
    expect(within(facts).getByText("Tue 8 Dec, 02:00 · 18.4 GB")).toBeTruthy();
    const detail = within(facts).getByText(/vzdump-qemu-9001-demo/);
    expect(detail.getAttribute("data-slot")).toBe("fact-detail");
    expect(detail.className).toContain("text-fg-muted");
  });

  it("selects Steps and lists the tabs in order, hiding History when there is none", () => {
    render_(plan);
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual(["Steps", "Checks", "Exactly what will run", "What it touches"]);
    expect(screen.getByRole("tab", { name: /^Steps/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows History once the plan has an approval", () => {
    render_({ ...planApplied, brief });
    expect(screen.getByRole("tab", { name: "History" })).toBeTruthy();
  });

  it("puts the target and the expected result under What it touches", async () => {
    render_(plan);
    expect(document.querySelector("[data-slot=plan-summary]")).toBeNull();
    await openTab("What it touches");
    expect(screen.getByRole("heading", { name: "Target" })).toBeTruthy();
    expect(screen.getByText(/Expected result: The VM restarts/)).toBeTruthy();
  });

  it("opens the tab the URL hash names", () => {
    window.history.replaceState(null, "", "/#raw");
    render_(plan);
    expect(
      screen.getByRole("tab", { name: "Exactly what will run" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByRole("heading", { name: "The raw change" })).toBeTruthy();
  });

  it("writes the selected tab to the hash", async () => {
    render_(plan);
    await openTab(/^Checks/);
    expect(window.location.hash).toBe("#checks");
  });
});

describe("the raw change as formatted JSON", () => {
  it("shows the raw action as two-space-indented JSON in Exactly what will run", async () => {
    render_({
      ...planReboot,
      brief,
      rawChange: {
        action: "vm.reboot",
        params: {},
        steps: [{ index: 0, kind: "vm.reboot", params: {} }],
      },
    });
    await openTab("Exactly what will run");
    await userEvent.click(screen.getByText("The raw action as JSON"));
    const block = screen.getByRole("region", { name: "Raw action as JSON" });
    expect(block.textContent).toContain(
      '{\n  "action": "vm.reboot",\n  "params": {},\n  "steps": [',
    );
  });
});

describe("PlanCard without a brief (a plan made before spec 140)", () => {
  it("shows today's target and expected result above the tabs, and no facts", () => {
    render_(planBackup);
    expect(document.querySelector("[data-slot=brief-facts]")).toBeNull();
    const summary = document.querySelector("[data-slot=plan-summary]") as HTMLElement;
    expect(summary.textContent).toContain("Back up demo-web (VMID 9001) to demo-backup-store");
    expect(before(summary, screen.getByRole("tablist"))).toBe(true);
  });

  it("hides What it touches when nothing is behind it", () => {
    render_(planReboot);
    expect(screen.queryByRole("tab", { name: "What it touches" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "History" })).toBeNull();
  });
});

describe("Steps: one line each", () => {
  it("shows a plain label, the number and the state, not the dotted kind or raw JSON", () => {
    render_({ ...planRollback, brief });
    const rows = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Take a snapshot");
    expect(rows[1]?.textContent).toContain("Roll the VM back to the snapshot");
    expect(rows[0]?.textContent).not.toContain("snapshot.create");
    expect(rows[0]?.textContent).not.toContain("ip-safety");
    expect(rows[0]?.querySelector("[data-slot=json-block]")).toBeNull();
  });

  it("opens in place to labelled parameters and the raw JSON, and closes again", async () => {
    render_({ ...planRollback, brief });
    const first = screen.getByRole("button", { name: /Take a snapshot/ });
    expect(first.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    const row = first.closest("li") as HTMLElement;
    const params = within(row).getByLabelText("Step 1 parameters");
    expect(params.textContent).toContain("ip-safety-3f9a12bc");
    const json = within(row).getByRole("region", { name: "Step 1 as sent" });
    expect(json.textContent).toBe('{\n  "name": "ip-safety-3f9a12bc"\n}');
    await userEvent.click(first);
    expect(within(row).queryByRole("region", { name: "Step 1 as sent" })).toBeNull();
  });
});

describe("Checks and warnings", () => {
  const warned = {
    ...planBackup,
    brief,
    warnings: [{ code: "backup.too-big", message: "The backup is estimated at 250.0 GB." }],
  };

  it("counts the warnings the operator still has to accept on the tab, and offers a way to them beside the blocked Approve", async () => {
    render_(warned, { onApprove: vi.fn() });
    const checks = screen.getByRole("tab", { name: /^Checks/ });
    expect(checks.querySelector("[data-slot=section-tab-count]")?.textContent).toBe("1");
    expect((screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open Checks" }));
    expect(screen.getByRole("checkbox")).toBeTruthy();
  });
});

describe("tab counts mean something needs the operator", () => {
  it("never counts the steps on the Steps tab", () => {
    render_({ ...planBackup, brief });
    const steps = screen.getByRole("tab", { name: /^Steps/ });
    expect(steps.querySelector("[data-slot=section-tab-count]")).toBeNull();
  });

  it("drops the Checks count once the operator accepts the warning", async () => {
    render_(
      {
        ...planBackup,
        brief,
        warnings: [{ code: "backup.too-big", message: "The backup is estimated at 250.0 GB." }],
      } as PlanDetailView,
      { onApprove: vi.fn() },
    );
    const checks = screen.getByRole("tab", { name: /^Checks/ });
    expect(checks.querySelector("[data-slot=section-tab-count]")?.textContent).toBe("1");
    await openTab(/^Checks/);
    await userEvent.click(screen.getByRole("checkbox"));
    expect(checks.querySelector("[data-slot=section-tab-count]")).toBeNull();
  });
});

describe("a destructive plan", () => {
  const plan = { ...planRollback, brief };

  it("keeps the band, the loss list, the raw change and the guard above the tabs", () => {
    render_(plan, { onApprove: vi.fn() });
    const tablist = screen.getByRole("tablist");
    for (const el of [
      screen.getByRole("heading", { name: "Destructive action" }),
      screen.getByRole("heading", { name: "What will be lost" }),
      screen.getByRole("heading", { name: "The raw change" }),
      screen.getByRole("button", { name: "Approve rollback" }),
    ]) {
      expect(before(el, tablist)).toBe(true);
    }
    expect(screen.getByRole("checkbox")).toBeTruthy();
  });

  it("has no Exactly what will run tab, because the raw change is already in view", () => {
    render_(plan);
    expect(screen.queryByRole("tab", { name: "Exactly what will run" })).toBeNull();
  });

  it("states the safety snapshot under What it touches", async () => {
    render_(plan);
    await openTab("What it touches");
    expect(document.querySelector("[data-slot=snapshot-guard]")).toBeTruthy();
  });
});
