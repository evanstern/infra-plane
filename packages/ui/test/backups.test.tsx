import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import {
  BackupFlagBadge,
  SOURCE_CHECK_DESCRIPTION,
  SourceCheckBadge,
  SourceCheckHead,
  VerificationBadge,
} from "../src/components/ds/backup-badges";
import { BackupRow } from "../src/components/ds/backup-row";
import { ProofForm } from "../src/components/ds/proof-form";
import { SizeTrend } from "../src/components/ds/size-trend";
import { backupRecent, backupSubjects } from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");

describe("flag and verification badges", () => {
  it("shows the flag as text, not colour alone", () => {
    render(<BackupFlagBadge flag="verification-failed" />);
    expect(screen.getByText("verification failed")).toBeTruthy();
  });
  it("shows unverified as a state of its own", () => {
    render(
      <VerificationBadge verification={{ state: "unverified", reason: null, checkedAt: null }} />,
    );
    expect(screen.getByText("unverified")).toBeTruthy();
  });
});

describe("SourceCheckBadge", () => {
  const badge = (state: "verified" | "failed" | "pending" | "unverified") => {
    const { container } = render(
      <SourceCheckBadge verification={{ state, reason: null, checkedAt: null }} />,
    );
    return container.querySelector('[data-slot="status-badge"]');
  };
  it.each([
    ["verified", "checked", "ok"],
    ["failed", "check failed", "danger"],
    ["pending", "checking", "neutral"],
    ["unverified", "not checked", "neutral"],
  ] as const)("%s reads %s in the %s hue", (state, label, hue) => {
    const el = badge(state);
    expect(el?.textContent).toContain(label);
    expect(el?.getAttribute("data-hue")).toBe(hue);
  });
  it("never styles not checked as a warning or danger", () => {
    const hue = badge("unverified")?.getAttribute("data-hue");
    expect(hue).not.toBe("warn");
    expect(hue).not.toBe("danger");
    expect(hue).not.toBe("action");
  });
});

describe("SizeTrend", () => {
  it("names the newest size and the direction in text", () => {
    render(<SizeTrend sizes={[10 * 1024 ** 3, 3 * 1024 ** 3]} />);
    expect(screen.getByText("3.0 GiB")).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("down");
  });
  it("draws the line in the first chart token", () => {
    render(<SizeTrend sizes={[10 * 1024 ** 3, 3 * 1024 ** 3]} />);
    expect(screen.getByRole("img").getAttribute("class")).toContain("text-chart-1");
  });
  it("shows a dash for no sizes", () => {
    render(<SizeTrend sizes={[]} />);
    expect(screen.getByText("-")).toBeTruthy();
  });
});

describe("BackupRow", () => {
  const renderRow = (i: number) => {
    const row = backupSubjects[i];
    if (!row) throw new Error("fixture missing");
    return render(
      <MemoryRouter>
        <table>
          <tbody>
            <BackupRow row={row} nowMs={NOW} />
          </tbody>
        </table>
      </MemoryRouter>,
    );
  };
  it("links the subject, shows its flags and a missing backup", () => {
    renderRow(0);
    expect(screen.getByRole("link", { name: "demo-cache" }).getAttribute("href")).toBe(
      "/estate/vms/9004/backups",
    );
    expect(screen.getByText("no backup", { selector: "[data-slot=status-badge]" })).toBeTruthy();
  });
  it("shows the verification outcome and every flag of a flagged subject", () => {
    renderRow(1);
    const cells = within(screen.getByRole("row"));
    expect(cells.getByText("verification failed")).toBeTruthy();
    expect(cells.getByText("size drop")).toBeTruthy();
    expect(cells.getByText("unproven")).toBeTruthy();
  });
  it("words a proof outcome as passed or failed, never succeeded (T049)", () => {
    renderRow(2);
    const badge = screen.getByText("passed", { selector: "[data-slot=status-badge]" });
    expect(badge).toBeTruthy();
    expect(screen.queryByText("succeeded", { selector: "[data-slot=status-badge]" })).toBeNull();
  });
  it("shows the proof age for a proven subject", () => {
    renderRow(2);
    expect(screen.getByText("passed 4d ago")).toBeTruthy();
  });
});

describe("ProofForm", () => {
  it("posts the chosen backup and fields as a request", async () => {
    const onSubmit = vi.fn();
    render(<ProofForm backups={backupRecent} onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Restored to"), "demo-scratch");
    await userEvent.type(screen.getByLabelText("What you checked"), "Booted it");
    await userEvent.click(screen.getByLabelText("Failed"));
    await userEvent.type(screen.getByLabelText("Evidence"), "log excerpt");
    await userEvent.click(screen.getByRole("button", { name: "Record restore proof" }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      backupSourceName: "hypervisor",
      backupId: backupRecent[0]?.id,
      restoredTo: "demo-scratch",
      checks: "Booted it",
      outcome: "failed",
      evidence: "log excerpt",
    });
  });
  it("announces an error and explains an empty backup list", () => {
    const { rerender } = render(<ProofForm backups={backupRecent} error="no" onSubmit={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toBe("no");
    rerender(<ProofForm backups={[]} onSubmit={vi.fn()} />);
    expect(screen.getByText(/no backup to prove/)).toBeTruthy();
  });
});

describe("SourceCheckHead", () => {
  it("names the column and describes it as the source's own check", () => {
    render(
      <table>
        <thead>
          <tr>
            <SourceCheckHead />
          </tr>
        </thead>
      </table>,
    );
    const head = screen.getByRole("columnheader", { name: "Source check" });
    expect(head.getAttribute("title")).toBe(SOURCE_CHECK_DESCRIPTION);
    expect(head).toHaveProperty("textContent");
  });
});
