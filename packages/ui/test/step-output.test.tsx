import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PlanCard } from "../src/components/ds/plan-card";
import { outputText } from "../src/components/ds/step-output";
import { planApplied, planReboot } from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const lines = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ step: 0, text: `line ${i + 1}` }));

const renderCard = (plan: never, stepLogs: { step: number; text: string }[] = []) =>
  render(
    <MemoryRouter>
      <PlanCard plan={plan} nowMs={NOW} stepLogs={stepLogs} />
    </MemoryRouter>,
  );

describe("step output (spec 148)", () => {
  it("shows the last 10 lines of a finished step when opened, the rest behind Show all", async () => {
    const user = userEvent.setup();
    renderCard(planApplied as never, lines(25));
    await user.click(screen.getByRole("button", { name: /Reboot the VM/ }));
    const out = screen.getByRole("region", { name: "Step 1 output" });
    expect(out.textContent).toContain("line 25");
    expect(out.textContent).toContain("line 16");
    expect(out.textContent).not.toContain("line 15\n");
    expect(out.textContent).not.toContain("line 1\n");
    await user.click(within(out).getByRole("button", { name: "Show all 25 lines" }));
    expect(out.textContent).toContain("line 1\n");
    expect(within(out).getByRole("button", { name: "Show only the last 10 lines" })).toBeTruthy();
  });

  it("offers no Show all for 10 lines or fewer", async () => {
    const user = userEvent.setup();
    renderCard(planApplied as never, lines(10));
    await user.click(screen.getByRole("button", { name: /Reboot the VM/ }));
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("opens the running step on its own, and not the finished or waiting ones", () => {
    const [first] = planReboot.steps;
    const plan = {
      ...planReboot,
      status: "applying",
      steps: [
        { ...first, status: "succeeded", message: "the VM restarted" },
        {
          ...first,
          index: 1,
          kind: "vm.start",
          status: "running",
          startedAt: "2026-12-09T12:04:00Z",
        },
        { ...first, index: 2, kind: "vm.shutdown", status: "pending" },
      ],
    } as never;
    renderCard(plan, [{ step: 1, text: "starting VM" }]);
    const rows = Array.from(document.querySelectorAll("[data-slot=step-row]"));
    expect(rows.map((r) => r.getAttribute("data-open"))).toEqual(["false", "true", "false"]);
    expect(screen.getByRole("region", { name: "Step 2 output" }).textContent).toContain(
      "starting VM",
    );
  });

  it("says a finished step's result in words on its row", () => {
    const [first] = planReboot.steps;
    const plan = {
      ...planApplied,
      steps: [{ ...first, status: "succeeded", message: "the VM restarted" }],
    } as never;
    renderCard(plan);
    expect(document.querySelector("[data-slot=step-result]")?.textContent).toBe("the VM restarted");
  });

  it("formats JSON output and leaves other text as written", () => {
    expect(outputText('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(outputText("{not json")).toBe("{not json");
    expect(outputText("plain  text")).toBe("plain  text");
  });
});

describe("host command output (spec 148)", () => {
  const hostPlan = () => {
    const [first] = planReboot.steps;
    return {
      ...planApplied,
      action: "host.command",
      steps: [
        { ...first, kind: "host.command", status: "failed", message: "the command exited with 2" },
      ],
    } as never;
  };
  const run = {
    planId: "plan-demo-0003",
    entity: "vm:9004",
    account: "ip-runbook",
    exitCode: 2,
    durationMs: 1500,
    stdout: "up 3 days",
    stderr: "warning: demo",
    truncated: false,
    error: null,
    errorMessage: null,
  };

  it("shows stdout and stderr labelled, with the exit code, when the step opens", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PlanCard plan={hostPlan()} nowMs={NOW} hostRun={run} />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: /Run the command on the host/ }));
    const out = screen.getByRole("region", { name: "Command output" });
    expect(out.querySelector("[data-slot=exit-code]")?.textContent).toBe("exit code 2");
    expect(out.querySelector("[data-stream=stdout]")?.textContent).toContain("up 3 days");
    expect(out.querySelector("[data-stream=stderr]")?.textContent).toContain("warning: demo");
    expect(within(out).getByText("Standard error (stderr)")).toBeTruthy();
  });

  it("says when a stream is empty and when no result came back", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PlanCard
          plan={hostPlan()}
          nowMs={NOW}
          hostRun={{ ...run, exitCode: null, stdout: "", stderr: "", error: "timeout" } as never}
        />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: /Run the command on the host/ }));
    expect(screen.getByText("no result: timeout")).toBeTruthy();
    expect(screen.getAllByText("Nothing was written.")).toHaveLength(2);
  });
});
