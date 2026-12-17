// Spec 181 T007: "Checked in a sandbox: passed" or "failed", the excerpt behind a disclosure, a
// failed check as a warning that does not stop approval, and a check that could not run.
import type { DeployPreview } from "@infra-plane/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PlanPreviews, SandboxCheckSummary } from "../src/components/ds/plan-previews";

const check = (passed: boolean, excerpt = ""): DeployPreview => ({
  kind: "sandbox-check",
  ok: true,
  text: excerpt,
  error: null,
  truncated: false,
  sandbox: {
    kind: "sandbox-check",
    recipe: "compose",
    passed,
    exitCode: passed ? 0 : 1,
    excerpt,
    sandboxKind: "fake",
    ranAt: "2026-12-17T10:00:00.000Z",
  },
});

describe("sandbox check result", () => {
  it("says passed", () => {
    render(<SandboxCheckSummary previews={[check(true)]} />);
    expect(screen.getByText(/Checked in a sandbox: passed/)).toBeTruthy();
    expect(screen.queryByText(/Warning/)).toBeNull();
  });

  it("says failed with a warning and the excerpt behind a disclosure", async () => {
    render(
      <SandboxCheckSummary previews={[check(false, "services.web.image must be a string")]} />,
    );
    expect(screen.getByText(/Checked in a sandbox: failed/)).toBeTruthy();
    expect(screen.getByText(/can still be approved/)).toBeTruthy();
    const details = document.querySelector("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(screen.getByText("Output"));
    expect(details.open).toBe(true);
    expect(screen.getByText("services.web.image must be a string")).toBeTruthy();
  });

  it("says when the check could not run", () => {
    render(
      <SandboxCheckSummary
        previews={[
          {
            kind: "sandbox-check",
            ok: false,
            text: "",
            error: "the sandbox could not be opened",
            truncated: false,
          },
        ]}
      />,
    );
    expect(screen.getByText(/Not checked in a sandbox/)).toBeTruthy();
    expect(screen.getByText(/could not be opened/)).toBeTruthy();
  });

  it("shows nothing for previews with no check, and appears under the previews heading", () => {
    const { container } = render(<SandboxCheckSummary previews={[]} />);
    expect(container.firstChild).toBeNull();
    render(<PlanPreviews previews={[check(false, "bad")]} />);
    expect(screen.getByRole("region", { name: "Sandbox check" })).toBeTruthy();
  });
});
