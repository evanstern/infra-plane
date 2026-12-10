import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CitationChip, type CitationChipProps } from "../app/components/ds/citation-chip";

const base: CitationChipProps = {
  handle: "demo-runbook#1",
  state: "supported",
  snippet: "Restart demo-web with vm.reboot after a config change.",
  source: "runbooks/demo-web.md",
  version: "v14",
  updatedAt: "2026-12-08T09:00:00Z",
  href: "https://docs.example.internal/runbooks/demo-web",
  openDelay: 0,
  closeDelay: 0,
};

describe("CitationChip", () => {
  it.each([
    ["supported", "mid"],
    ["unsupported", "solid"],
    ["checking", "pale"],
    ["stale", "pale"],
  ] as const)("renders the %s state on the %s rung with its icon", (state, rung) => {
    const { container } = render(<CitationChip {...base} state={state} />);
    const chip = container.querySelector("[data-slot=citation-chip]");
    expect(chip?.getAttribute("data-state")).toBe(state);
    expect(chip?.getAttribute("data-rung")).toBe(rung);
    expect(chip?.querySelector("svg")).not.toBeNull();
    expect(chip?.textContent).toContain("demo-runbook#1");
    expect(screen.getByText(state, { selector: ".sr-only" })).toBeTruthy();
  });

  it("opens the hover card on hover", async () => {
    render(<CitationChip {...base} />);
    expect(screen.queryByText(base.snippet)).toBeNull();
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(screen.getByText("runbooks/demo-web.md")).toBeTruthy();
    expect(screen.getByText("v14")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open original/ }).getAttribute("href")).toBe(
      base.href,
    );
  });

  it("shows a stale badge in the card when the source changed", async () => {
    render(<CitationChip {...base} state="stale" />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(document.querySelector("[data-slot=status-badge][data-state=stale]")).not.toBeNull();
  });

  it("shows no stale badge for a supported citation", async () => {
    render(<CitationChip {...base} />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(document.querySelector("[data-slot=status-badge][data-state=stale]")).toBeNull();
  });
});

describe("CitationChip hover card (TASK-13 T037)", () => {
  it("renders the not-verified state on the pale rung with a text label", () => {
    const { container } = render(<CitationChip {...base} state="not-verified" />);
    const chip = container.querySelector("[data-slot=citation-chip]");
    expect(chip?.getAttribute("data-state")).toBe("not-verified");
    expect(chip?.getAttribute("data-rung")).toBe("pale");
    expect(screen.getByText("not verified", { selector: ".sr-only" })).toBeTruthy();
  });

  it("shows 'version unknown' when no version is known", async () => {
    render(<CitationChip {...base} version={null} />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText("version unknown")).toBeTruthy());
  });

  it("labels the time 'as of' for a live source and 'as indexed' for a document", async () => {
    const { unmount } = render(<CitationChip {...base} kind="live" />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(/^as of /)).toBeTruthy());
    unmount();
    render(<CitationChip {...base} kind="document" />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(/^as indexed /)).toBeTruthy());
  });

  it("omits the link when the source has none", async () => {
    render(<CitationChip {...base} href={undefined} />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows why a not-verified citation was not verified in its hover card", async () => {
    render(
      <CitationChip {...base} state="not-verified" reason="the check did not finish in time" />,
    );
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() =>
      expect(screen.getByText("Not verified: the check did not finish in time")).toBeTruthy(),
    );
  });

  it("shows no reason line without a reason, or for another state", async () => {
    const { rerender } = render(<CitationChip {...base} state="not-verified" />);
    await userEvent.hover(screen.getByRole("button", { name: /demo-runbook#1/ }));
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(document.body.textContent).not.toContain("Not verified:");
    rerender(
      <CitationChip {...base} state="supported" reason="the check did not finish in time" />,
    );
    expect(document.body.textContent).not.toContain("Not verified:");
  });
});

describe("CitationChip keyboard popover (TASK-25 T001, OC-6)", () => {
  const chipButton = () => screen.getByRole("button", { name: /demo-runbook#1/ });

  it("opens no card on keyboard focus alone", async () => {
    render(<CitationChip {...base} />);
    await userEvent.tab();
    expect(document.activeElement?.getAttribute("data-slot")).toBe("citation-chip");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(base.snippet)).toBeNull();
  });

  it.each([["{Enter}"], [" "]])("opens a labelled modal popover on %j", async (key) => {
    render(<CitationChip {...base} />);
    await userEvent.tab();
    await userEvent.keyboard(key);
    const dialog = await screen.findByRole("dialog", { name: "Citation demo-runbook#1 details" });
    expect(dialog.getAttribute("data-slot")).toBe("citation-popover");
    expect(within(dialog).getByText(base.snippet)).toBeTruthy();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it("opens the popover on click", async () => {
    render(<CitationChip {...base} />);
    await userEvent.click(chipButton());
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("keeps Tab inside the popover and reaches Open original", async () => {
    render(<CitationChip {...base} />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    const link = within(dialog).getByRole("link", { name: /Open original/ });
    for (let i = 0; i < 4; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
      if (document.activeElement === link) break;
    }
    expect(document.activeElement).toBe(link);
  });

  it("closes on Escape, returns focus to the chip and reopens no card", async () => {
    render(<CitationChip {...base} />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(chipButton());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(base.snippet)).toBeNull();
  });

  it("calls onOpen when the popover opens", async () => {
    const onOpen = vi.fn();
    render(<CitationChip {...base} onOpen={onOpen} />);
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("dialog");
    expect(onOpen).toHaveBeenCalled();
  });

  it("still opens the hover card on hover, with no dialog", async () => {
    render(<CitationChip {...base} />);
    await userEvent.hover(chipButton());
    await waitFor(() => expect(screen.getByText(base.snippet)).toBeTruthy());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
