import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RunToolLine, RunToolRow } from "../src/components/ds/run-tool-row";
import { StatusBadge } from "../src/components/ds/status-badge";
import { findState, STATES } from "../src/lib/states";

describe("Run family", () => {
  it("has the six A2A states with the proposed icon, hue and rung", () => {
    const rows = STATES.filter((s) => s.family === "Run").map((s) => [
      s.state,
      s.label,
      s.icon,
      s.hue,
      s.rung,
    ]);
    expect(rows).toEqual([
      ["submitted", "submitted", "Send", "neutral", "pale"],
      ["working", "working", "HalfCircle", "action", "solid"],
      ["input-required", "input required", "Hand", "action", "solid"],
      ["completed", "completed", "CircleCheck:filled", "ok", "mid"],
      ["failed", "failed", "CircleX:filled", "danger", "solid"],
      ["canceled", "canceled", "Ban", "neutral", "pale"],
    ]);
    expect(findState("Run", "input-required")?.label).toBe("input required");
  });

  it("draws every Run state as a pill with an icon and its label", () => {
    for (const s of STATES.filter((x) => x.family === "Run")) {
      const { container, unmount } = render(<StatusBadge family="Run" state={s.state} />);
      const badge = container.querySelector("[data-slot=status-badge]");
      expect(badge?.textContent).toBe(s.label);
      expect(badge?.querySelector("svg")).not.toBeNull();
      unmount();
    }
  });
});

describe("RunToolRow", () => {
  const call = {
    name: "get_vm",
    arguments: { vmid: 101 },
    summary: "vm-example-01 is running",
    at: "2026-12-11T10:00:05Z",
  };

  it("shows the capability id, arguments, time and result summary", () => {
    const { container } = render(<RunToolRow n={1} call={call} />);
    expect(screen.getByText("get_vm")).toBeTruthy();
    expect(screen.getByText('{"vmid":101}')).toBeTruthy();
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe(call.at);
    expect(screen.getByText("vm-example-01 is running")).toBeTruthy();
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("succeeded");
  });

  it("shows a call without a summary as running and has no raw disclosure", () => {
    const { container } = render(<RunToolRow n={1} call={{ ...call, summary: null }} />);
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("running");
    expect(screen.queryByText("Raw result")).toBeNull();
  });

  it("expands the raw result on request", async () => {
    render(<RunToolRow n={1} call={{ ...call, raw: '{"status":"running"}' }} />);
    expect(screen.queryByText('{"status":"running"}')).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /raw result/i }));
    expect(screen.getByText('{"status":"running"}')).toBeTruthy();
  });
});

describe("RunToolLine (spec 155)", () => {
  const call = {
    name: "get_vm",
    arguments: { vmid: 101 },
    summary: "vm-example-01 is running",
    at: "2026-12-11T10:00:05Z",
  };

  it("is one line: number, the result in words and the time; the tool and request stay closed", () => {
    const { container } = render(<RunToolLine n={3} call={call} />);
    const summary = container.querySelector("details > summary");
    expect(summary?.textContent).toContain("3");
    expect(summary?.textContent).toContain("vm-example-01 is running");
    expect(summary?.querySelector("time")?.getAttribute("datetime")).toBe(call.at);
    expect(container.querySelector("details")?.hasAttribute("open")).toBe(false);
  });

  it("opens in place to the tool id, the request and the answer as formatted JSON", () => {
    const { container } = render(
      <RunToolLine n={1} open call={{ ...call, raw: '{"status":"running","vmid":101}' }} />,
    );
    const body = container.querySelector("[data-slot=run-call-body]") as HTMLElement;
    expect(body.textContent).toContain("Tool");
    expect(body.querySelector(".mono")?.textContent).toBe("get_vm");
    const asked = screen.getByRole("region", { name: "Asked with" });
    expect(asked.textContent).toBe('{\n  "vmid": 101\n}');
    const answer = screen.getByRole("region", { name: "Answer" });
    expect(answer.textContent).toBe('{\n  "status": "running",\n  "vmid": 101\n}');
  });

  it("says the answer is kept as a summary only when the runtime kept no raw result", () => {
    render(<RunToolLine n={1} open call={call} />);
    expect(screen.queryByRole("region", { name: "Answer" })).toBeNull();
    expect(screen.getByText(/keeps only the summary/i)).toBeTruthy();
  });

  it("reads Running... for a call without a summary yet", () => {
    const { container } = render(<RunToolLine n={1} call={{ ...call, summary: null }} />);
    expect(container.querySelector("summary")?.textContent).toContain("Running...");
    expect(container.querySelector("[data-state=running]")).not.toBeNull();
  });

  it("shows a raw result that is not JSON as text", () => {
    render(<RunToolLine n={1} open call={{ ...call, raw: "plain words" }} />);
    expect(screen.getByRole("region", { name: "Answer" }).textContent).toBe('"plain words"');
  });
});
