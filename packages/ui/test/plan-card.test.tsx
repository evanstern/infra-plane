import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { PlanCard } from "../src/components/ds/plan-card";
import {
  blastRadiusSix,
  planApplied,
  planBackup,
  planReboot,
  planRemount,
  planRollback,
} from "../src/lib/fixtures";
import { openTab } from "./open-tab";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const renderCard = (props: Partial<React.ComponentProps<typeof PlanCard>> & { plan: never }) =>
  render(
    <MemoryRouter>
      <PlanCard nowMs={NOW} {...props} />
    </MemoryRouter>,
  );

describe("PlanCard, vm.backup", () => {
  it("shows the VM, storage, mode and the last size, with no destructive band", () => {
    renderCard({ plan: planBackup as never });
    expect(
      screen.getByText(/Back up demo-web \(VMID 9001\) to demo-backup-store, snapshot mode/),
    ).toBeTruthy();
    expect(screen.getByText(/The newest backup is 12\.4 GiB\./)).toBeTruthy();
    expect(screen.getAllByText(/snapshot mode, compressed with zstd/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Destructive action" })).toBeNull();
  });
});

describe("PlanCard, storage.remount", () => {
  it("names the mount point, links the share and the VM, and has no destructive band", () => {
    renderCard({ plan: planRemount as never });
    const target = document.querySelector("[data-slot=mount-target]");
    expect(target?.textContent).toContain("/mnt/media");
    expect(screen.getByRole("link", { name: "nas-a/media" }).getAttribute("href")).toBe(
      "/estate/shares/nas-a/media",
    );
    expect(screen.getByRole("link", { name: "VMID 9001" }).getAttribute("href")).toBe(
      "/estate/vms/9001",
    );
    expect(screen.getByText(/Expected result: The mount answers and reads ok/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Destructive action" })).toBeNull();
  });

  it("omits the VM link when the host has no VM", () => {
    const p = { ...planRemount, target: { ...planRemount.target, vmid: null } };
    renderCard({ plan: p as never });
    expect(screen.queryByRole("link", { name: /VMID/ })).toBeNull();
  });
});

describe("PlanCard", () => {
  it("shows an amber band, the raw action, the loss list and the steps for a destructive plan", async () => {
    renderCard({ plan: planRollback as never });
    expect(screen.getByRole("heading", { name: "Destructive action" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What will be lost" })).toBeTruthy();
    expect(screen.getByText("Raw action:")).toBeTruthy();
    // The raw change stays open in view on a destructive plan; it is not a tab there.
    expect(screen.getByRole("heading", { name: "The raw change" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Exactly what will run" })).toBeNull();
    const steps = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(steps).toHaveLength(2);
    expect(steps[0]?.textContent).toContain("Take a snapshot");
    expect(screen.getByLabelText("Plan status: pending")).toBeTruthy();
    await openTab("Checks");
    expect(screen.getByText("Drift fingerprint")).toBeTruthy();
    expect(screen.getAllByText("10m 00s left", { exact: false }).length).toBe(2);
  });

  it("keeps the loss list out of the red family", () => {
    const { container } = renderCard({ plan: planRollback as never });
    const lost = screen.getByRole("heading", { name: "What will be lost" }).closest("section");
    expect(lost?.className).toContain("bg-bg-warn-soft");
    expect(container.innerHTML).not.toMatch(/fg-danger|bg-danger/);
  });

  it("shows no band and approves in one step for a non-destructive plan", async () => {
    const onApprove = vi.fn();
    renderCard({ plan: planReboot as never, onApprove });
    expect(screen.queryByRole("heading", { name: "Destructive action" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("guards a destructive plan and sends the plan version it showed", async () => {
    const onApprove = vi.fn();
    renderCard({ plan: planRollback as never, onApprove });
    const approve = screen.getByRole("button", { name: "Approve rollback" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(approve);
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
  });

  it("labels the approve button by the plan action: rollback stays rollback, delete says delete", () => {
    const deletePlan = {
      ...planRollback,
      action: "snapshot.delete",
      params: { names: ["before-upgrade"] },
    };
    const { unmount } = renderCard({ plan: planRollback as never, onApprove: vi.fn() });
    expect(screen.getByRole("button", { name: "Approve rollback" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve delete" })).toBeNull();
    unmount();
    renderCard({ plan: deletePlan as never, onApprove: vi.fn() });
    expect(screen.getByRole("button", { name: "Approve delete" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve rollback" })).toBeNull();
  });

  it("falls back to plain Approve for any other destructive action", () => {
    renderCard({
      plan: { ...planRollback, action: "vm.shutdown" } as never,
      onApprove: vi.fn(),
    });
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  it("shows the approver identity and the outcome once decided and applied", async () => {
    renderCard({ plan: planApplied as never });
    await openTab("History");
    expect(screen.getByText("Approved by")).toBeTruthy();
    expect(screen.getAllByText("demo-operator").length).toBeGreaterThan(0);
    // Playwright matches this text on the span's full text content; the e2e walk relies on it.
    expect(document.body.textContent).toContain("outcome: succeeded");
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });
});

describe("PlanCard blast radius", () => {
  it("shows the blast radius when the plan carries one", async () => {
    renderCard({ plan: { ...planReboot, blastRadius: blastRadiusSix } as never });
    await openTab("What it touches");
    expect(screen.getByRole("heading", { name: "Blast radius: 6" })).toBeTruthy();
  });

  it("shows no section for a plan made before the feature", () => {
    renderCard({ plan: planReboot as never });
    expect(screen.queryByText(/Blast radius/)).toBeNull();
  });
});

describe("PlanCard, requester word (spec 073)", () => {
  it("names the scheduled check that proposed the plan, and shows nothing otherwise", () => {
    const { unmount } = renderCard({
      plan: { ...planBackup, params: { ...planBackup.params, requester: "drift.check" } } as never,
    });
    expect(document.querySelector("[data-slot=requester]")?.textContent).toBe("via drift.check");
    unmount();
    renderCard({ plan: planBackup as never });
    expect(document.querySelector("[data-slot=requester]")).toBeNull();
  });
});

describe("PlanCard, backup warnings and disks (spec 081)", () => {
  const warned = {
    ...planBackup,
    warnings: [{ code: "backup.too-big", message: "The backup is estimated at 250.0 GB." }],
    backupEstimate: { bytes: 250e9, basis: "disk-sizes" },
    backupDisks: {
      included: [{ key: "scsi0", sizeBytes: 250e9, skipped: null }],
      skipped: [{ key: "scsi1", sizeBytes: null, skipped: "marked in Proxmox, not on the list" }],
    },
  };

  it("shows included and skipped disks and the estimate basis, and no device path", async () => {
    renderCard({ plan: warned as never });
    await openTab("What it touches");
    expect(screen.getByLabelText("Included disks").textContent).toContain("scsi0: included");
    expect(screen.getByLabelText("Skipped disks").textContent).toContain("not on the list");
    expect(
      screen.getByText(/Estimated size: 250\.0 GB, from the sizes of the included disks/),
    ).toBeTruthy();
    expect(document.body.textContent).not.toContain("/dev/");
  });

  it("approves and runs from the main button, and shows the band for an approved plan (ADR-0130)", async () => {
    const onApprove = vi.fn();
    const onApproveAndRun = vi.fn();
    const onRun = vi.fn();
    const { unmount } = renderCard({ plan: planReboot as never, onApprove, onApproveAndRun });
    await userEvent.click(screen.getByRole("button", { name: /^Approve and run/ }));
    expect(onApproveAndRun).toHaveBeenCalledExactlyOnceWith(3);
    await userEvent.click(screen.getByRole("button", { name: "Approve only" }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(3);
    unmount();
    renderCard({
      plan: { ...planReboot, status: "approved" } as never,
      onApprove,
      onRun,
      runRefusal: "Reason.",
    });
    expect(screen.getByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(screen.getByText(/It was not run: Reason\./)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it("never offers Approve and run on a destructive plan, even when the screen can run", () => {
    renderCard({
      plan: planRollback as never,
      onApprove: vi.fn(),
      onApproveAndRun: vi.fn(),
    });
    expect(screen.queryByRole("button", { name: /Approve and run/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Approve rollback" })).toBeTruthy();
  });

  it("keeps Approve disabled until the warning box is checked, then sends the code", async () => {
    const onApprove = vi.fn();
    renderCard({ plan: warned as never, onApprove });
    await openTab(/^Checks/);
    const box = screen.getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(false);
    const approve = screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    await userEvent.click(box);
    expect(approve.disabled).toBe(false);
    await userEvent.click(approve);
    expect(onApprove).toHaveBeenCalledWith(warned.version, ["backup.too-big"]);
  });

  it("a plan without warnings approves as before, with no override", async () => {
    const onApprove = vi.fn();
    renderCard({ plan: planBackup as never, onApprove });
    await userEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(planBackup.version);
  });
});
