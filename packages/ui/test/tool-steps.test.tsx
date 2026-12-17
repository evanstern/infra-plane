import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  formatToolDuration,
  StepsLine,
  ToolRow,
  type ToolStep,
} from "../src/components/ds/tool-steps";

const step = (over: Partial<ToolStep> = {}): ToolStep => ({
  callId: "call-1",
  operation: "get_vm",
  arguments: { vm: "vm-example-01" },
  state: "succeeded",
  durationMs: 14,
  summary: "vm-example-01 is running",
  handle: "S2",
  ...over,
});

describe("formatToolDuration", () => {
  it("shows milliseconds under a second, seconds above, and a dash while running", () => {
    expect(formatToolDuration(14)).toBe("14 ms");
    expect(formatToolDuration(1250)).toBe("1.3 s");
    expect(formatToolDuration(null)).toBe("");
  });
});

describe("ToolRow", () => {
  it("shows the number, capability id, arguments, time, state pill and result summary", () => {
    const { container } = render(<ToolRow n={2} step={step()} />);
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("get_vm")).toBeTruthy();
    expect(screen.getByText('{"vm":"vm-example-01"}')).toBeTruthy();
    expect(screen.getByText("14 ms")).toBeTruthy();
    expect(screen.getByText("vm-example-01 is running")).toBeTruthy();
    const pill = container.querySelector("[data-slot=status-badge]");
    expect(pill?.textContent).toBe("succeeded");
  });

  it("names every state as text: running, succeeded, refused, failed", () => {
    for (const state of ["running", "succeeded", "refused", "failed"] as const) {
      const { container, unmount } = render(
        <ToolRow n={1} step={step({ state, durationMs: null, summary: null })} />,
      );
      expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe(state);
      unmount();
    }
  });

  it("carries no effect mark on a read call", () => {
    const { container } = render(<ToolRow n={1} step={step()} />);
    expect(container.querySelector("[data-slot=effect-mark]")).toBeNull();
  });

  it("shows arguments as an empty object when the model sent none", () => {
    render(<ToolRow n={1} step={step({ arguments: undefined })} />);
    expect(screen.getByText("{}")).toBeTruthy();
  });
});

describe("StepsLine", () => {
  const steps = [step(), step({ callId: "c2", operation: "list_vms", summary: "3 VMs" })];

  it("renders nothing for no steps", () => {
    const { container } = render(<StepsLine steps={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("is folded by default: a button with aria-expanded false and no rows", () => {
    render(<StepsLine steps={steps} />);
    const b = screen.getByRole("button", { name: /2 tool calls/ });
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("list_vms")).toBeNull();
  });

  it("says '1 tool call' for one", () => {
    render(<StepsLine steps={[step()]} />);
    expect(screen.getByRole("button", { name: /1 tool call$/ })).toBeTruthy();
  });

  it("expands with a click and with the keyboard, and folds again", async () => {
    const user = userEvent.setup();
    render(<StepsLine steps={steps} />);
    const b = screen.getByRole("button", { name: /2 tool calls/ });
    await user.click(b);
    expect(b.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("list_vms")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    b.focus();
    await user.keyboard("{Enter}");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard(" ");
    expect(b.getAttribute("aria-expanded")).toBe("true");
    expect(b.getAttribute("aria-controls")).toBe(
      document.querySelector("[data-slot=steps-list]")?.id,
    );
  });

  it("can start open", () => {
    render(<StepsLine steps={steps} defaultOpen />);
    expect(screen.getByText("get_vm")).toBeTruthy();
  });

  it("notes calls still running in the folded line", () => {
    render(<StepsLine steps={[step({ state: "running", durationMs: null, summary: null })]} />);
    expect(screen.getByRole("button").textContent).toContain("running");
  });
});

describe("ToolRow with a guard note (spec 173 D7)", () => {
  const reasons = [{ code: "instruction-in-data", message: "Orders to the assistant." }];

  it("marks a flagged result with the word Flagged and the reasons", () => {
    const { container } = render(
      <ToolRow n={1} step={step({ guard: { decision: "flag", reasons } })} />,
    );
    const mark = container.querySelector("[data-slot=tool-row-guard]");
    expect(mark?.textContent).toContain("Flagged");
    expect(mark?.textContent).toContain("Orders to the assistant.");
  });

  it("says Held back for a blocked result, and shows nothing for a step without a note", () => {
    const blocked = render(
      <ToolRow n={1} step={step({ guard: { decision: "block", reasons } })} />,
    );
    expect(blocked.container.querySelector("[data-slot=tool-row-guard]")?.textContent).toContain(
      "Held back",
    );
    blocked.unmount();
    const clean = render(<ToolRow n={1} step={step()} />);
    expect(clean.container.querySelector("[data-slot=tool-row-guard]")).toBeNull();
  });
});
