import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PlanCard } from "../src/components/ds/plan-card";
import { elapsedText, percentOfLog } from "../src/components/ds/plan-progress";
import { planApplied, planReboot } from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const started = "2026-12-09T12:02:50Z";

const running = (extra: Record<string, unknown> = {}) => {
  const [first] = planReboot.steps;
  return {
    ...planReboot,
    status: "applying",
    steps: [
      { ...first, status: "running", startedAt: started },
      { ...first, index: 1, kind: "vm.start", status: "pending", startedAt: null },
    ],
    ...extra,
  } as never;
};

const renderCard = (plan: never, stepLogs: { step: number; text: string }[] = []) =>
  render(
    <MemoryRouter>
      <PlanCard plan={plan} nowMs={NOW} stepLogs={stepLogs} />
    </MemoryRouter>,
  );

describe("PlanProgress", () => {
  it("reads step n of m, the step and elapsed time, with no bar when no figure exists", () => {
    renderCard(running(), [{ step: 0, text: "starting task" }]);
    const line = document.querySelector("[data-slot=plan-progress]");
    expect(line?.textContent).toContain("Step 1 of 2 · Reboot the VM");
    expect(line?.textContent).toContain("2 min 10 s");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("draws a bar with its value when the running step's log reports a percentage", () => {
    renderCard(running(), [
      { step: 0, text: "INFO:  12% (3.8 GiB of 32.0 GiB) in 3s" },
      { step: 0, text: "INFO:  45% (14.4 GiB of 32.0 GiB) in 1m 2s" },
      { step: 1, text: "INFO:  99% (1 GiB of 1 GiB) in 1s" },
    ]);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("45");
  });

  it("shows nothing for a plan that is not applying", () => {
    renderCard(planApplied as never);
    expect(document.querySelector("[data-slot=plan-progress]")).toBeNull();
  });

  it("takes only a figure shaped like a task's own percentage", () => {
    expect(percentOfLog([{ text: "disk 90% full (warning)" }])).toBeNull();
    expect(percentOfLog([{ text: "INFO: 150% (x of y)" }])).toBeNull();
    expect(percentOfLog([{ text: "100% (done)" }])).toBe(100);
    expect(percentOfLog([])).toBeNull();
  });

  it("words elapsed time", () => {
    expect([elapsedText(42), elapsedText(130), elapsedText(3900)]).toEqual([
      "42 s",
      "2 min 10 s",
      "1 h 5 min",
    ]);
  });
});
