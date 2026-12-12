import type { ConfirmationView } from "@infra-plane/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { Confirmation } from "../src/components/ds/confirmation";
import { confirmationPending } from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const actor = { kind: "operator" as const, name: "demo-operator" };
const noop = () => undefined;
const view = (over: Partial<ConfirmationView> = {}): ConfirmationView => ({
  ...confirmationPending,
  ...over,
});
const renderIt = (
  c: ConfirmationView,
  over: Partial<React.ComponentProps<typeof Confirmation>> = {},
) =>
  render(
    <Confirmation
      confirmation={c}
      actor={actor}
      nowMs={NOW}
      onConfirm={noop}
      onCancel={noop}
      onUndo={noop}
      {...over}
    />,
  );

describe("Confirmation of a write that starts a run (spec 053)", () => {
  const run = (over: Partial<ConfirmationView> = {}) =>
    view({
      operation: "start_investigation",
      summary: "Start an investigation of Check down on vm-example-01?",
      reasonRequired: false,
      mark: "run",
      records: [
        {
          kind: "agent-run",
          id: "check.down:vm-example-01",
          label: "vm-example-01",
          state: "starts a run",
        },
      ],
      ...over,
    });

  it("shows the 'starts a run' mark instead of 'asks first'", () => {
    const { container } = renderIt(run());
    expect(
      container.querySelector("[data-slot=effect-mark][data-effect=run]")?.textContent,
    ).toContain("starts a run");
    expect(screen.queryByText(/asks first/)).toBeNull();
    expect(screen.getByText(/Starts an agent run/)).toBeTruthy();
  });

  it("links the new run once confirmed", () => {
    render(
      <MemoryRouter>
        <Confirmation
          confirmation={run({
            state: "confirmed",
            settledAt: "2026-12-09T12:04:00Z",
            link: { href: "/agents/runs/run-1", label: "Open the run" },
          })}
          actor={actor}
          nowMs={NOW}
          onConfirm={noop}
          onCancel={noop}
          onUndo={noop}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Open the run" }).getAttribute("href")).toBe(
      "/agents/runs/run-1",
    );
  });
});

describe("Confirmation", () => {
  it("is inline: no border, no fill, no band", () => {
    const { container } = renderIt(view());
    const root = container.querySelector("[data-slot=confirmation]") as HTMLElement;
    expect(root.className).not.toMatch(/(^|\s)border(\s|$)|bg-|rounded/);
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(container.querySelector("[data-slot=plan-card]")).toBeNull();
  });

  it("asks one bold question with the mark, lists every record, and says it is a record of its own", () => {
    renderIt(view());
    expect(screen.getByText("Snooze 2 inbox items until Monday 09:00?").className).toContain(
      "font-bold",
    );
    expect(screen.getByText(/asks first/)).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("drifted");
    expect(rows[0]?.textContent).toContain("item:drift");
    expect(screen.getByText(/A record of infra-plane's own/)).toBeTruthy();
  });

  it("disables Confirm with text until a reason is given, then sends it", async () => {
    const onConfirm = vi.fn();
    renderIt(view(), { onConfirm });
    const confirm = screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(screen.getByText("Give a reason to confirm.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Reason, kept in the audit log"), " noisy ");
    expect(confirm.disabled).toBe(false);
    expect(screen.queryByText("Give a reason to confirm.")).toBeNull();
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith("noisy");
  });

  it("needs no reason when the write does not", () => {
    renderIt(view({ reasonRequired: false }));
    expect((screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("cancels", async () => {
    const onCancel = vi.fn();
    renderIt(view(), { onCancel });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("settles to one line with the actor, via assistant and Undo while it can be undone", async () => {
    const onUndo = vi.fn();
    renderIt(view({ state: "confirmed", canUndo: true, reason: "r" }), { onUndo });
    const line = screen.getByText(/via assistant/).closest("p") as HTMLElement;
    expect(line.textContent).toContain("demo-operator");
    expect(line.textContent).toContain("Snooze 2 inbox items until Monday 09:00");
    expect(screen.queryByRole("textbox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it("offers no Undo when the write declares no inverse", () => {
    renderIt(view({ state: "confirmed", canUndo: false }));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("reads Cancelled, undone, failed and expired", () => {
    const { rerender } = renderIt(view({ state: "cancelled" }));
    expect(screen.getByText("Cancelled. Nothing was written.")).toBeTruthy();
    rerender(
      <Confirmation
        confirmation={view({ state: "undone" })}
        actor={actor}
        nowMs={NOW}
        onConfirm={noop}
        onCancel={noop}
        onUndo={noop}
      />,
    );
    expect(screen.getByText(/both writes are in the audit log/)).toBeTruthy();
    rerender(
      <Confirmation
        confirmation={view({ state: "failed", message: "item not found" })}
        actor={actor}
        nowMs={NOW}
        onConfirm={noop}
        onCancel={noop}
        onUndo={noop}
      />,
    );
    expect(screen.getByText(/Nothing was written\. item not found/)).toBeTruthy();
    rerender(
      <Confirmation
        confirmation={view({ expiresAt: "2026-12-09T12:00:00Z" })}
        actor={actor}
        nowMs={NOW}
        onConfirm={noop}
        onCancel={noop}
        onUndo={noop}
      />,
    );
    expect(screen.getByText(/Expired\. Nothing was written/)).toBeTruthy();
  });
});

describe("Confirmation of a knowledge capture (spec 072)", () => {
  const capture = (over: Partial<ConfirmationView> = {}) =>
    view({
      operation: "knowledge_capture_decision",
      summary: 'Write the decision "Pin the image digest" to akashic',
      reasonRequired: false,
      records: [{ kind: "decision", id: "new", label: "Pin the image digest", state: "new" }],
      note: "Undo within 15 minutes deletes the entry again.",
      entry: {
        type: "decision",
        title: "Pin the image digest",
        body: "Notes line.",
        tags: ["images", "release"],
        sources: [{ ref: "source:docs/relay.md", title: "Relay notes" }],
        context: "Two ways to publish.",
        options: ["Floating tag", "Pinned digest"],
        choice: "Pinned digest",
        reasons: ["Reproducible"],
      },
      ...over,
    });

  it("shows the exact entry, and the note instead of the 'nothing outside' line", () => {
    const { container } = renderIt(capture());
    const entry = container.querySelector("[data-slot=confirmation-entry]");
    expect(entry?.textContent).toContain("Pin the image digest");
    expect(entry?.textContent).toContain("Two ways to publish.");
    expect(entry?.textContent).toContain("Pinned digest");
    expect(entry?.textContent).toContain("images, release");
    expect(entry?.textContent).toContain("Relay notes: source:docs/relay.md");
    expect(screen.getByText(/Undo within 15 minutes/)).toBeTruthy();
    expect(screen.queryByText(/Nothing outside it changes/)).toBeNull();
  });

  it("offers Undo with the entry's URN until the window ends", () => {
    const settled = capture({
      state: "confirmed",
      canUndo: true,
      undoUntil: "2026-12-09T12:20:00Z",
      link: { href: "urn:infra-plane:decision:abc", label: "urn:infra-plane:decision:abc" },
    });
    const { container, unmount } = renderIt(settled);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(container.querySelector("[data-slot=confirmation-urn]")?.textContent).toBe(
      "urn:infra-plane:decision:abc",
    );
    unmount();
    renderIt(settled, { nowMs: Date.parse("2026-12-09T12:21:00Z") });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("shows a runbook change as a diff, and links the pull request on the forge", () => {
    const diff = {
      left: { label: "main", handle: "left", asOf: "2026-12-09T12:00:00Z" },
      right: { label: "proposed", handle: "right", asOf: "2026-12-09T12:00:00Z" },
      lines: [
        { sign: "-" as const, key: "1", value: "old", text: "- old" },
        { sign: "+" as const, key: "1", value: "new", text: "+ new" },
      ],
      unchanged: 3,
    };
    const pending = view({
      operation: "forge_open_runbook_change",
      summary: "Open a draft pull request against example/infra (main) that changes a.md?",
      reasonRequired: false,
      records: [{ kind: "pull-request", id: "example/infra#new", label: "Note", state: "draft" }],
      diff,
      note: "A draft pull request is opened. Undo is not offered: close the pull request on the forge.",
    });
    const { container, unmount } = renderIt(pending);
    expect(
      container.querySelector("[data-slot=confirmation-diff] [data-slot=diff-block]"),
    ).toBeTruthy();
    expect(screen.getByText(/close the pull request on the forge/)).toBeTruthy();
    unmount();
    const done = renderIt({
      ...pending,
      state: "confirmed",
      canUndo: false,
      link: {
        href: "https://forge.example.internal/example/infra/pull/1",
        label: "Pull request #1",
      },
    });
    const a = done.container.querySelector("a[data-slot=confirmation-link]");
    expect(a?.getAttribute("href")).toBe("https://forge.example.internal/example/infra/pull/1");
    expect(a?.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByText(/close the pull request on the forge/)).toBeTruthy();
  });
});
