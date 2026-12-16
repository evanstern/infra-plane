// Spec 142 T004: the stack head is a brief; Restart and Stop of a single workload and Explain sit
// in the Actions menu, and each Restart or Stop still makes a plan.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, detail, host, layoutData, renderAt, workload } from "./stack-fixtures";

const askText = vi.fn();
let assistant: { askText: typeof askText; askScreen: boolean } | null = null;
vi.mock("../app/components/assistant/assistant-provider", () => ({
  useOptionalAssistant: () => assistant,
}));

const single = () =>
  layoutData({
    host: host({
      stacks: [{ name: "demo-shop", workloads: 1, running: 1, notRunning: 0, unhealthy: 0 }],
    }),
    detail: detail({ workloads: [workload("web")], volumes: undefined, networks: undefined }),
  });

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        {
          id: "plan-1",
          version: 1,
          createdAt: "2026-12-11T10:00:00Z",
          action: "workload.restart",
          target: {
            kind: "workload",
            host: "docker-example-01",
            stack: "demo-shop",
            workloadId: "web",
            workloadName: "demo-shop-web",
            vmid: 9001,
          },
          vmid: 9001,
          params: {},
          requestedBy: { kind: "operator", subject: "op", issuer: "https://idp.example.internal" },
          fingerprint: {
            workloadId: "web",
            imageRef: null,
            imageDigest: null,
            state: "running",
            targetCounter: 0,
          },
          steps: [],
          destructive: false,
          expectedResult: "restarted",
          status: "pending",
          expiresAt: "2026-12-12T10:00:00Z",
          updatedAt: "2026-12-11T10:00:00Z",
          approvalId: null,
          outcome: null,
          outcomeMessage: null,
        },
        { status: 201 },
      ),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  askText.mockReset();
  assistant = null;
});

describe("the stack head", () => {
  it("shows the brief: where it runs, how many containers are up, and three facts", async () => {
    renderAt(BASE);
    await screen.findByRole("heading", { name: "demo-shop", level: 1 });
    expect(
      screen.getByText("Runs on docker-example-01 (VM vm-example-01). 1 of 2 containers running."),
    ).toBeTruthy();
    const facts = within(document.querySelector("[data-slot=head-facts]") as HTMLElement);
    expect(facts.getAllByRole("term").map((t) => t.textContent)).toEqual([
      "Running",
      "Host",
      "Unhealthy",
    ]);
  });

  it("has no Actions menu when there is nothing to put in it", async () => {
    renderAt(BASE);
    await screen.findByRole("heading", { name: "demo-shop", level: 1 });
    expect(screen.queryByRole("button", { name: /Actions for/ })).toBeNull();
  });

  it("puts a single workload's Restart and Stop in the menu; Restart makes a plan", async () => {
    const router = renderAt(BASE, single());
    await userEvent.click(await screen.findByRole("button", { name: "Actions for demo-shop" }));
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: /^Stop demo-shop-web/ })).toBeTruthy();
    await userEvent.click(menu.getByRole("menuitem", { name: /^Restart demo-shop-web/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/plans/plan-1"));
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call?.[0]).toBe("/api/plans");
    const init = call?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      action: "workload.restart",
      workloadId: "web",
    });
  });

  it("offers Explain this stack in the menu where there is an assistant", async () => {
    assistant = { askText, askScreen: false };
    renderAt(BASE);
    await userEvent.click(await screen.findByRole("button", { name: "Actions for demo-shop" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Explain this stack" }));
    expect(askText).toHaveBeenCalledTimes(1);
  });
});
