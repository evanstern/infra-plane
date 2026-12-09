import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApproveGuard, type ApproveGuardProps } from "../app/components/ds/approve-guard";

const base: ApproveGuardProps = {
  destructive: true,
  target: "demo-db (VMID 9002)",
  lossSummary: "all changes since snapshot demo-snap",
  planVersion: 3,
  status: "pending",
  expiresAt: "2026-12-09T12:15:00Z",
  scope: "plan-1",
  approveLabel: "Approve rollback",
  onApprove: () => {},
};

const approveButton = () => screen.getByRole("button", { name: /^Approve/ });
const checkbox = () =>
  screen.getByRole("checkbox", {
    name: "I understand demo-db (VMID 9002) loses all changes since snapshot demo-snap",
  });

describe("ApproveGuard, destructive plan", () => {
  it("disables approve until the loss is acknowledged", async () => {
    const onApprove = vi.fn();
    render(<ApproveGuard {...base} onApprove={onApprove} />);
    expect((approveButton() as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(approveButton());
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("enables approve after acknowledgement and submits the plan version the operator saw", async () => {
    const onApprove = vi.fn();
    render(<ApproveGuard {...base} onApprove={onApprove} />);
    await userEvent.click(checkbox());
    expect((approveButton() as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(approveButton());
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("reaches both steps by keyboard: Space toggles the checkbox, Enter activates approve", async () => {
    const onApprove = vi.fn();
    const user = userEvent.setup();
    render(<ApproveGuard {...base} onApprove={onApprove} />);
    await user.tab();
    expect(document.activeElement).toBe(checkbox());
    await user.keyboard(" ");
    expect((checkbox() as HTMLInputElement).checked).toBe(true);
    await user.tab();
    expect(document.activeElement).toBe(approveButton());
    await user.keyboard("{Enter}");
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("does nothing on the global shortcut, even after acknowledgement", async () => {
    const onApprove = vi.fn();
    render(<ApproveGuard {...base} onApprove={onApprove} />);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
    await userEvent.click(checkbox());
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    fireEvent.keyDown(document.body, { key: "Enter", ctrlKey: true });
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("lets no single click or key press approve", async () => {
    const onApprove = vi.fn();
    const user = userEvent.setup();
    render(<ApproveGuard {...base} onApprove={onApprove} />);
    await user.click(approveButton());
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onApprove).not.toHaveBeenCalled();
  });

  it.each([
    ["plan version", { planVersion: 4 }],
    ["status", { status: "approved" }],
    ["expiry", { expiresAt: "2026-12-09T12:30:00Z" }],
    ["route", { scope: "plan-2" }],
  ])("resets the acknowledgement when the %s changes", async (_name, change) => {
    const { rerender } = render(<ApproveGuard {...base} />);
    await userEvent.click(checkbox());
    expect((checkbox() as HTMLInputElement).checked).toBe(true);
    rerender(<ApproveGuard {...base} {...change} />);
    expect((checkbox() as HTMLInputElement).checked).toBe(false);
  });

  it("keeps the acknowledgement when an unrelated prop changes", async () => {
    const { rerender } = render(<ApproveGuard {...base} busy={false} />);
    await userEvent.click(checkbox());
    rerender(<ApproveGuard {...base} busy />);
    expect((checkbox() as HTMLInputElement).checked).toBe(true);
  });

  it("calls reject without the acknowledgement", async () => {
    const onReject = vi.fn();
    render(<ApproveGuard {...base} onReject={onReject} />);
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledOnce();
  });
});

describe("ApproveGuard, non-destructive plan", () => {
  const plain = { ...base, destructive: false, approveLabel: "Approve" };

  it("shows no acknowledgement and approves in one step", async () => {
    const onApprove = vi.fn();
    render(<ApproveGuard {...plain} onApprove={onApprove} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    await userEvent.click(approveButton());
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("approves on the global shortcut", () => {
    const onApprove = vi.fn();
    render(<ApproveGuard {...plain} onApprove={onApprove} />);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("does not approve on the shortcut while busy", () => {
    const onApprove = vi.fn();
    render(<ApproveGuard {...plain} busy onApprove={onApprove} />);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onApprove).not.toHaveBeenCalled();
  });
});
