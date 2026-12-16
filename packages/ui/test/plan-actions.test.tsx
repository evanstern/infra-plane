import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApprovedBand, lapseText, PlanActions } from "../src/components/ds/plan-actions";

const base = {
  destructive: false,
  target: "demo-vm (VMID 9001)",
  lossSummary: "",
  planVersion: 3,
  status: "pending",
  expiresAt: "2026-12-09T12:15:00Z",
  scope: "plan-demo-0001",
  shortcut: false,
};

describe("PlanActions", () => {
  it("offers Approve and run, Approve only and Reject on a plan that is not destructive", async () => {
    const onApproveAndRun = vi.fn();
    const onApprove = vi.fn();
    const onReject = vi.fn();
    render(
      <PlanActions
        {...base}
        onApproveAndRun={onApproveAndRun}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Approve and run" }));
    expect(onApproveAndRun).toHaveBeenCalledExactlyOnceWith(3);
    await userEvent.click(screen.getByRole("button", { name: "Approve only" }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("never offers Approve and run on a destructive plan (ADR-0130 decision 3)", () => {
    render(
      <PlanActions
        {...base}
        destructive
        lossSummary="all changes since snapshot x"
        approveLabel="Approve rollback"
        onApproveAndRun={vi.fn()}
        onApprove={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /Approve and run/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve only" })).toBeNull();
    expect(
      (screen.getByRole("button", { name: "Approve rollback" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("disables both approving buttons while a reason blocks them, and keeps Reject", () => {
    render(
      <PlanActions
        {...base}
        blockedReason="Accept every warning to enable Approve."
        onApproveAndRun={vi.fn()}
        onApprove={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    expect(
      (screen.getByRole("button", { name: "Approve and run" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Approve only" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole("button", { name: "Reject" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("runs on cmd+Enter from the main button when the shortcut is on", async () => {
    const onApproveAndRun = vi.fn();
    render(
      <PlanActions
        {...base}
        shortcut
        onApproveAndRun={onApproveAndRun}
        onApprove={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(onApproveAndRun).toHaveBeenCalledExactlyOnceWith(3);
  });
});

describe("ApprovedBand", () => {
  const NOW = Date.parse("2026-12-09T12:01:00Z");

  it("says nothing has run yet, when the approval lapses, and has one button", async () => {
    const onRun = vi.fn();
    render(<ApprovedBand expiresAt="2026-12-09T12:15:00Z" nowMs={NOW} onRun={onRun} />);
    expect(screen.getByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(screen.getByText(/Lapses at \d\d:\d\d, in 14 min/)).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it("shows the refusal's reason when the apply half was refused", () => {
    render(
      <ApprovedBand
        expiresAt="2026-12-09T12:15:00Z"
        nowMs={NOW}
        onRun={vi.fn()}
        refusal="The VM changed after this plan was made."
      />,
    );
    expect(
      screen.getByText(/It was not run: The VM changed after this plan was made\./),
    ).toBeTruthy();
  });

  it("links to the plan page where it cannot run the plan itself", () => {
    render(
      <ApprovedBand expiresAt="2026-12-09T12:15:00Z" nowMs={NOW} runHref="/plans/plan-demo-0001" />,
    );
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
    expect(screen.getByRole("link", { name: "Run it on the plan page" }).getAttribute("href")).toBe(
      "/plans/plan-demo-0001",
    );
  });
});

describe("lapseText", () => {
  it("rounds minutes up and does not go negative", () => {
    const at = "2026-12-09T12:15:00Z";
    expect(lapseText(at, Date.parse("2026-12-09T12:14:30Z"))).toMatch(/in 1 min$/);
    expect(lapseText(at, Date.parse("2026-12-09T12:20:00Z"))).toMatch(/, now$/);
  });
});
