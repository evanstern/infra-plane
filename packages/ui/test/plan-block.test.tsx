import type { ApprovalView, DisplayPart } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DisplayBlock } from "../src/components/ds/display-blocks";
import { PlanBlock, PlanBlockCompact, PlanRow } from "../src/components/ds/plan-block";
import { PlanCard } from "../src/components/ds/plan-card";
import {
  blastRadiusSix,
  chatPlanCompact,
  chatPlanFull,
  chatPlanRow,
  planReboot,
} from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const noop = () => undefined;

describe("PlanBlock", () => {
  it("keeps Approve disabled, with the reason in text, until the raw change is opened", async () => {
    const onApprove = vi.fn();
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    const approve = screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(screen.getByText("Open the raw change to enable Approve.")).toBeTruthy();
    // The closed section shows the first lines of the change.
    expect(screen.getByText(/\$ qm reboot 9001/)).toBeTruthy();
    await userEvent.click(screen.getByText("The raw change"));
    expect((screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByText("Open the raw change to enable Approve.")).toBeNull();
  });

  it("keeps Approve disabled for a plan with a warning, even with the raw change open, and points to the plan page (spec 081 D11)", async () => {
    const warned = {
      ...chatPlanFull,
      warnings: [{ code: "backup.too-big", message: "The backup is estimated at 250.0 GB." }],
    };
    render(<PlanBlock plan={warned} nowMs={NOW} onApprove={vi.fn()} onReject={noop} />);
    await userEvent.click(screen.getByText("The raw change"));
    expect((screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/Open the plan page to approve it/)).toBeTruthy();
  });

  it("approves the version it showed, and rejects", async () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    render(
      <PlanBlock
        plan={chatPlanFull}
        current={{ status: "pending", version: 2, approval: null }}
        nowMs={NOW}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );
    await userEvent.click(screen.getByText("The raw change"));
    await userEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(2);
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("binds no global shortcut: cmd+Enter approves nothing", async () => {
    const onApprove = vi.fn();
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    await userEvent.click(screen.getByText("The raw change"));
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("settles to one line naming who approved which version, where and when", () => {
    const approval: ApprovalView = {
      id: "approval-1",
      version: 1,
      createdAt: "2026-12-09T12:04:00Z",
      planId: "plan-demo-0041",
      decision: "approve",
      operator: { subject: "demo-operator", issuer: "x", displayName: "demo-operator" },
      planVersion: 1,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "chat",
    } as ApprovalView;
    render(
      <PlanBlock
        plan={chatPlanFull}
        current={{ status: "approved", version: 1, approval }}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    const line = screen.getByText(/approved plan-demo-0041 version 1 in chat/);
    expect(line.textContent).toContain("at ");
    expect(screen.getByText(/Not applied yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Apply on the plan page" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });
});

describe("PlanBlockCompact", () => {
  it("shows the amber band, the first loss line and a link, and no approve control", () => {
    const { container } = render(<PlanBlockCompact plan={chatPlanCompact} />);
    expect(screen.getByRole("heading", { name: "Destructive action" })).toBeTruthy();
    expect(screen.getByText(/Everything since snapshot before-upgrade is lost/)).toBeTruthy();
    expect(screen.getByText(/Review and approve on the plan page/)).toBeTruthy();
    expect(container.querySelector("a[href='/plans/plan-demo-0043']")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("[data-slot=approve-guard]")).toBeNull();
  });
});

describe("PlanRow", () => {
  it("is one line with Open, and expands in place", async () => {
    const onOpen = vi.fn();
    render(
      <PlanRow plan={chatPlanRow} onOpen={onOpen}>
        <p>the full block</p>
      </PlanRow>,
    );
    expect(screen.getAllByText("plan-demo-0042").length).toBeGreaterThan(0);
    expect(screen.getByText("Create a snapshot of demo-db")).toBeTruthy();
    expect(screen.getByText(/demo-db \(VMID 9002\)/)).toBeTruthy();
    expect(screen.queryByText("the full block")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Open/ }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.getByText("the full block")).toBeTruthy();
  });
});

describe("the display registry", () => {
  const part = (payload: unknown): DisplayPart =>
    ({
      id: "display-1",
      handle: null,
      kind: "plan",
      caption: "x",
      cap: null,
      fallbackText: "Reboot demo-web. Plan plan-demo-0041, pending.",
      asOf: "2026-12-09T12:00:00Z",
      openFullSize: null,
      payload,
    }) as DisplayPart;

  it("draws each plan variant, with no generic frame around a row or a compact block", () => {
    const { container, rerender } = render(<DisplayBlock part={part(chatPlanFull)} />);
    expect(container.querySelector("[data-slot=plan-block]")).toBeTruthy();
    rerender(<DisplayBlock part={part(chatPlanRow)} />);
    expect(container.querySelector("[data-slot=plan-row]")).toBeTruthy();
    expect(container.querySelector("[data-slot=display-block]")).toBeNull();
    rerender(<DisplayBlock part={part(chatPlanCompact)} />);
    expect(container.querySelector("[data-slot=plan-block-compact]")).toBeTruthy();
  });

  it("reads a plan payload it cannot parse as its fallback text", () => {
    render(<DisplayBlock part={part({ variant: "future" })} />);
    expect(screen.getByText(/Reboot demo-web\. Plan plan-demo-0041/)).toBeTruthy();
  });
});

describe("PlanCard raw change", () => {
  const raw = {
    action: "vm.reboot" as const,
    params: {},
    steps: [{ index: 0, kind: "vm.reboot" as const, params: {} }],
  };
  it("shows the raw change in view on the plan page", () => {
    render(
      <MemoryRouter>
        <PlanCard plan={{ ...planReboot, rawChange: raw }} nowMs={NOW} />
      </MemoryRouter>,
    );
    const section = screen.getByRole("heading", { name: "The raw change" }).closest("section");
    expect(section).toBeTruthy();
    expect(within(section as HTMLElement).getByText(/Raw action:/)).toBeTruthy();
  });

  it("says approved in chat when the approval came from chat", () => {
    const approval = {
      id: "a",
      version: 1,
      createdAt: "2026-12-09T12:04:00Z",
      planId: "p",
      decision: "approve",
      operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
      planVersion: 3,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "chat",
    } as never;
    render(
      <MemoryRouter>
        <PlanCard plan={{ ...planReboot, status: "approved", approval }} nowMs={NOW} />
      </MemoryRouter>,
    );
    expect(screen.getByText(/approved in chat/)).toBeTruthy();
  });
});

describe("PlanBlock blast radius", () => {
  it("collapses the list after five rows", async () => {
    render(
      <PlanBlock
        plan={{ ...chatPlanFull, blastRadius: blastRadiusSix }}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByRole("heading", { name: "Blast radius: 6" })).toBeTruthy();
    expect(screen.queryByText("Proxy")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show all 6" }));
    expect(screen.getByText("Proxy")).toBeTruthy();
  });

  it("shows no section when the payload has none", () => {
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={noop} onReject={noop} />);
    expect(screen.queryByText(/Blast radius/)).toBeNull();
  });
});
