// Spec 081 T008: Settings → Skipped disks. Rows with source and state, the command (never a device
// path), "not found", read-only notes, and the add, disable and remove actions. The api module's
// skip list calls are mocked; nothing else is.
import type { BackupSkipList, BackupSkipView } from "@infra-plane/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupSkipSection } from "../app/components/settings/backup-skip-section";

const getBackupSkip = vi.fn();
const putBackupSkip = vi.fn();
const removeBackupSkip = vi.fn();
vi.mock("../app/lib/api", async (orig) => ({
  ...(await orig<typeof import("../app/lib/api")>()),
  getBackupSkip: (...a: unknown[]) => getBackupSkip(...a),
  putBackupSkip: (...a: unknown[]) => putBackupSkip(...a),
  removeBackupSkip: (...a: unknown[]) => removeBackupSkip(...a),
}));

beforeEach(() => {
  for (const m of [getBackupSkip, putBackupSkip, removeBackupSkip]) m.mockReset();
});
afterEach(cleanup);

const entry = (over: Partial<BackupSkipView>): BackupSkipView => ({
  id: "9001:scsi1",
  vmid: 9001,
  disk: "scsi1",
  reason: "scratch disk",
  reasonSource: "file",
  origin: "file",
  enabled: true,
  version: null,
  state: "unmarked",
  command: `qm set 9001 --scsi1 "$(qm config 9001 | sed -n 's/^scsi1: //p'),backup=0"`,
  note: "The disk is not marked.",
  overrides: {},
  ...over,
});

const list = (entries: BackupSkipView[], readOnly = false): BackupSkipList => ({
  entries,
  readOnly,
});

describe("Settings, skipped disks", () => {
  it("shows a row as the disk and its reason, with the rest in Edit and no device path", async () => {
    getBackupSkip.mockResolvedValue(list([entry({})]));
    render(<BackupSkipSection csrf="c" />);
    expect(await screen.findByText("scratch disk")).toBeTruthy();
    expect(screen.getByText("VM 9001 scsi1")).toBeTruthy();
    expect(screen.queryByText(/not marked in Proxmox/)).toBeNull();
    expect(document.querySelector("[data-slot=skip-command]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Edit 9001 scsi1" }));
    expect(screen.getByText("file")).toBeTruthy();
    expect(screen.getByText(/not marked in Proxmox/)).toBeTruthy();
    expect(document.querySelector("[data-slot=skip-command]")?.textContent).toContain("backup=0");
    expect(document.body.textContent).not.toContain("/dev/");
  });

  it("says not found for a disk the VM lacks, with no command", async () => {
    getBackupSkip.mockResolvedValue(
      list([entry({ id: "9001:scsi7", disk: "scsi7", state: "not-found", command: null })]),
    );
    render(<BackupSkipSection csrf="c" />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit 9001 scsi7" }));
    expect(await screen.findByText(/not found/)).toBeTruthy();
    expect(document.querySelector("[data-slot=skip-command]")).toBeNull();
  });

  it("offers no edit when the list is read-only", async () => {
    getBackupSkip.mockResolvedValue(list([entry({})], true));
    render(<BackupSkipSection csrf="c" />);
    expect(await screen.findByText(/read-only here/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add skipped disk" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Details 9001 scsi1" }));
    expect(screen.getByText(/not marked in Proxmox/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("disables a file entry and removes an app entry, sending the version", async () => {
    getBackupSkip.mockResolvedValue(
      list([
        entry({}),
        entry({
          id: "9002:scsi2",
          vmid: 9002,
          disk: "scsi2",
          origin: "app",
          reasonSource: "app",
          version: 3,
          overrides: { reason: "cache" },
          reason: "cache",
        }),
      ]),
    );
    putBackupSkip.mockResolvedValue({});
    removeBackupSkip.mockResolvedValue({});
    render(<BackupSkipSection csrf="c" />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit 9001 scsi1" }));
    await userEvent.click(await screen.findByRole("button", { name: "Disable" }));
    await waitFor(() =>
      expect(putBackupSkip).toHaveBeenCalledWith(9001, "scsi1", { disabled: true }, null, "c"),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Edit 9002 scsi2" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(removeBackupSkip).toHaveBeenCalledWith(9002, "scsi2", 3, "c"));
  });

  it("adds an entry: Save stays disabled until VMID, disk and reason are given", async () => {
    getBackupSkip.mockResolvedValue(list([]));
    putBackupSkip.mockResolvedValue({});
    render(<BackupSkipSection csrf="c" />);
    await userEvent.click(await screen.findByRole("button", { name: "Add skipped disk" }));
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("VMID"), "9003");
    await userEvent.type(screen.getByLabelText(/^Disk/), "scsi3");
    await userEvent.type(screen.getByLabelText("Reason"), "scratch");
    expect(save.disabled).toBe(false);
    await userEvent.click(save);
    await waitFor(() =>
      expect(putBackupSkip).toHaveBeenCalledWith(9003, "scsi3", { reason: "scratch" }, null, "c"),
    );
  });
});
