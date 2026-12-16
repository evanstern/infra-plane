// Spec 046 T014: the entity pages offer "Explain <name>" (FR-009).
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

const askText = vi.fn();
vi.mock("../app/components/assistant/assistant-provider", () => ({
  useOptionalAssistant: () => ({ askText, askScreen: false }),
}));

import { explainPrompt } from "../app/lib/explain";
import VmLayout from "../app/routes/estate.vms.$vmid";
import { renderService, BASE as SERVICE_BASE } from "./service-fixtures";
import { renderAt, BASE as STACK_BASE } from "./stack-fixtures";

afterEach(() => {
  cleanup();
  askText.mockReset();
});

describe("Explain on entity pages", () => {
  it("is on the service page and asks about the service", async () => {
    renderService(SERVICE_BASE);
    await userEvent.click(await screen.findByRole("button", { name: "Explain The shop" }));
    expect(askText).toHaveBeenCalledWith(explainPrompt("service", "The shop"), expect.anything());
  });

  it("is on the stack page", async () => {
    renderAt(STACK_BASE);
    // Spec 142: on a stack, Explain is an item of the Actions menu.
    await userEvent.click(await screen.findByRole("button", { name: "Actions for demo-shop" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Explain this stack" }));
    expect(askText).toHaveBeenCalledWith(explainPrompt("stack", "demo-shop"), expect.anything());
  });

  it("is on the VM page", async () => {
    const vm = {
      vmid: 9001,
      name: "vm-example-01",
      node: "node-example-01",
      status: "running",
      lock: null,
      cpu: { count: 2, used: 0.1 },
      memory: { used: 1024 ** 3, max: 2 * 1024 ** 3 },
      disk: { max: 20 * 1024 ** 3 },
      uptimeSec: 3600,
    };
    const Layout = VmLayout as unknown as (p: { loaderData: unknown }) => React.ReactNode;
    const router = createMemoryRouter(
      [
        {
          id: "root",
          path: "/",
          loader: () => ({ csrf: "tok-1" }),
          children: [
            {
              path: "estate/vms/:vmid",
              element: (
                <Layout
                  loaderData={{
                    vm,
                    stale: false,
                    confirmedAt: null,
                    vmid: "9001",
                    canBackUp: false,
                    tabs: ["overview"],
                    stacks: [],
                  }}
                />
              ),
            },
          ],
        },
      ],
      { initialEntries: ["/estate/vms/9001"] },
    );
    render(<RouterProvider router={router} />);
    // Spec 142: on a VM, Explain is an item of the Actions menu.
    await userEvent.click(await screen.findByRole("button", { name: "Actions for vm-example-01" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Explain this VM" }));
    expect(askText).toHaveBeenCalledWith(explainPrompt("VM", "vm-example-01"), expect.anything());
  });
});
