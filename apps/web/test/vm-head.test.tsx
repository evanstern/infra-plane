// Spec 142 T003: the VM head is a brief with Console and an Actions menu. Every old button is an
// item of the menu and does what the button did: a plan for a power change or a backup, an agent
// run for "Check this VM", a question for "Explain this VM".
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkVmTask } from "../app/lib/agents";
import { explainPrompt } from "../app/lib/explain";

const askText = vi.fn();
let assistant: { askText: typeof askText; askScreen: boolean } | null = null;
vi.mock("../app/components/assistant/assistant-provider", () => ({
  useOptionalAssistant: () => assistant,
}));

const createPlan = vi.fn();
const createBackupPlan = vi.fn();
const startRun = vi.fn();
vi.mock("../app/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app/lib/api")>()),
  createPlan: (...args: unknown[]) => createPlan(...args),
  createBackupPlan: (...args: unknown[]) => createBackupPlan(...args),
  startRun: (...args: unknown[]) => startRun(...args),
}));

import { VmHead } from "../app/components/vm-head";

const vm = {
  vmid: 9001,
  name: "vm-example-01",
  node: "node-example-01",
  status: "running" as "running" | "stopped",
  lock: null as string | null,
  cpu: { count: 4, used: 0.48 },
  memory: { used: 3.9 * 1024 ** 3, max: 4 * 1024 ** 3 },
  disk: { used: 38 * 1024 ** 3, max: 64 * 1024 ** 3 },
  uptimeSec: 12 * 86_400 + 4 * 3600,
  observedAt: "2026-12-16T10:00:00Z",
};

type Props = Partial<React.ComponentProps<typeof VmHead>>;

function renderHead(props: Props = {}) {
  const router = createMemoryRouter(
    [
      {
        id: "root",
        path: "/",
        loader: () => ({ csrf: "tok-1" }),
        children: [
          {
            index: true,
            element: (
              <VmHead
                vm={vm}
                stale={false}
                confirmedAt={null}
                tabs={["overview"]}
                stackCount={3}
                canBackUp
                canConsole
                hasAgentRuntime
                diskForecast={null}
                {...props}
              />
            ),
          },
          { path: "plans/:id", element: <p>Plan page</p> },
          { path: "agents/runs/:id", element: <p>Run page</p> },
          { path: "estate/vms/:vmid/console", element: <p>Console page</p> },
          { path: "settings", element: <p>Settings page</p> },
        ],
      },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function openMenu() {
  await userEvent.click(await screen.findByRole("button", { name: "Actions for vm-example-01" }));
  return within(await screen.findByRole("menu"));
}

beforeEach(() => {
  createPlan.mockResolvedValue({ id: "plan-1" });
  createBackupPlan.mockResolvedValue({ id: "plan-2" });
  startRun.mockResolvedValue({ id: "run-1" });
});
afterEach(() => {
  cleanup();
  for (const f of [askText, createPlan, createBackupPlan, startRun]) f.mockReset();
  assistant = null;
});

describe("the VM head", () => {
  it("shows the brief: the state, a sentence, CPU, memory and disk, and no six buttons", async () => {
    renderHead();
    await screen.findByRole("heading", { level: 1, name: "vm-example-01" });
    expect(
      screen.getByText("Running on node-example-01 for 12 days. 3 stacks run here."),
    ).toBeTruthy();
    const facts = within(document.querySelector("[data-slot=head-facts]") as HTMLElement);
    expect(facts.getAllByRole("term").map((t) => t.textContent)).toEqual(["CPU", "Memory", "Disk"]);
    expect(facts.getByText("12%").parentElement?.textContent).toBe("12% of 4 cores");
    expect(facts.getByText("98%").parentElement?.textContent).toBe("98% of 4.0 GiB");
    expect(facts.getByText("38.0 GiB of 64.0 GiB")).toBeTruthy();
    // The two controls: Console and Actions. The old buttons are not in the head.
    expect(screen.getByRole("button", { name: "Console of vm-example-01" })).toBeTruthy();
    for (const name of ["Shut down", "Reboot", "Back up now", "Check this VM", "Explain"]) {
      expect(screen.queryByRole("button", { name: new RegExp(name) })).toBeNull();
    }
  });

  it("keeps the VMID, node, uptime and lock behind Details, and shows no lock pill when unlocked", async () => {
    renderHead();
    await screen.findByRole("heading", { level: 1, name: "vm-example-01" });
    const details = document.querySelector("[data-slot=head-details]") as HTMLElement;
    expect((details as HTMLDetailsElement).open).toBe(false);
    for (const word of ["VMID", "9001", "Uptime", "12 days", "Lock", "none"]) {
      expect(within(details).getByText(word)).toBeTruthy();
    }
    expect(screen.queryByText(/locked/i)).toBeNull();
  });

  it("shows a lock as a pill in the head, and offers no power change or backup while locked", async () => {
    renderHead({ vm: { ...vm, lock: "backup" } });
    expect(await screen.findByText(/locked/i)).toBeTruthy();
    const menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "Shut down" })).toBeNull();
    expect(menu.queryByRole("menuitem", { name: "Back up now" })).toBeNull();
    expect(menu.getByRole("menuitem", { name: /Check this VM/ })).toBeTruthy();
  });

  it("offers Shut down and Reboot on a running VM; each makes a plan and opens it", async () => {
    const router = renderHead();
    let menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "Start" })).toBeNull();
    await userEvent.click(menu.getByRole("menuitem", { name: "Shut down" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-1"));
    expect(createPlan).toHaveBeenCalledWith("vm.shutdown", 9001, {}, "tok-1");
    await router.navigate("/");
    menu = await openMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Reboot" }));
    await waitFor(() => expect(createPlan).toHaveBeenCalledWith("vm.reboot", 9001, {}, "tok-1"));
  });

  it("offers Start, not Shut down or Reboot, on a stopped VM", async () => {
    const router = renderHead({ vm: { ...vm, status: "stopped", uptimeSec: 0 } });
    const menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "Shut down" })).toBeNull();
    expect(menu.queryByRole("menuitem", { name: "Reboot" })).toBeNull();
    await userEvent.click(menu.getByRole("menuitem", { name: "Start" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-1"));
    expect(createPlan).toHaveBeenCalledWith("vm.start", 9001, {}, "tok-1");
  });

  it("makes no change while the hypervisor is unreachable", async () => {
    renderHead({ stale: true });
    const menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "Shut down" })).toBeNull();
    expect(menu.queryByRole("menuitem", { name: "Reboot" })).toBeNull();
    expect(menu.queryByRole("menuitem", { name: "Back up now" })).toBeNull();
  });

  it("Back up now makes a backup plan and opens it", async () => {
    const router = renderHead();
    const menu = await openMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Back up now" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-2"));
    expect(createBackupPlan).toHaveBeenCalledWith(9001, "tok-1");
  });

  it("leaves out Back up now when the hypervisor cannot back up", async () => {
    renderHead({ canBackUp: false });
    const menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "Back up now" })).toBeNull();
  });

  it("Check this VM starts a run about the VM, marked 'starts a run', and opens its page", async () => {
    const router = renderHead();
    const menu = await openMenu();
    const item = menu.getByRole("menuitem", { name: /Check this VM/ });
    expect(item.querySelector("[data-slot=effect-mark][data-effect=run]")?.textContent).toContain(
      "starts a run",
    );
    await userEvent.click(item);
    await waitFor(() => expect(router.state.location.pathname).toBe("/agents/runs/run-1"));
    const sent = startRun.mock.calls[0]?.[0] as { task: string; contextIds: string[] };
    expect(sent.task).toBe(checkVmTask(vm));
    expect(sent.contextIds).toEqual(["vm:9001"]);
  });

  it("Check this VM is disabled with its reason and a link to Settings without a runtime", async () => {
    renderHead({ hasAgentRuntime: false });
    const menu = await openMenu();
    const item = menu.getByRole("menuitem", { name: /Check this VM/ });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.getAttribute("aria-describedby")).toBe("check-vm-reason");
    expect(document.getElementById("check-vm-reason")?.textContent).toMatch(/No agent runtime/);
    expect(
      (document.getElementById("check-vm-reason") as HTMLAnchorElement).getAttribute("href"),
    ).toBe("/settings");
    expect(startRun).not.toHaveBeenCalled();
  });

  it("Explain this VM asks the assistant the VM's question, with the Actions button as opener", async () => {
    assistant = { askText, askScreen: false };
    renderHead();
    const trigger = await screen.findByRole("button", { name: "Actions for vm-example-01" });
    const menu = await openMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Explain this VM" }));
    expect(askText).toHaveBeenCalledWith(explainPrompt("VM", "vm-example-01"), trigger);
  });

  it("has no Explain item without an assistant", async () => {
    renderHead();
    const menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "Explain this VM" })).toBeNull();
  });

  it("Console is the primary button and opens its confirmation naming the VM", async () => {
    renderHead();
    await userEvent.click(await screen.findByRole("button", { name: "Console of vm-example-01" }));
    expect(await screen.findByText("Open a console on vm-example-01?")).toBeTruthy();
  });

  it("has no Console button without the capability, and the menu still works", async () => {
    renderHead({ canConsole: false });
    expect(screen.queryByRole("button", { name: /Console/ })).toBeNull();
    const menu = await openMenu();
    expect(menu.getByRole("menuitem", { name: "Reboot" })).toBeTruthy();
  });

  it("shows a failed plan as an alert in the head", async () => {
    createPlan.mockRejectedValue(new Error("The hypervisor refused"));
    renderHead();
    const menu = await openMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "Reboot" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The hypervisor refused");
  });

  it("shows the Needs you slot under the head", async () => {
    renderHead({ needsYou: <p>Needs you slot</p> });
    expect(await screen.findByText("Needs you slot")).toBeTruthy();
  });
});
