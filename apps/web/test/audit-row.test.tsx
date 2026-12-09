import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AuditRow, IntegrityBanner, outcomeFamily } from "../app/components/ds/audit-row";
import { auditEntries } from "../app/lib/fixtures";

function row(i: number, broken = false) {
  const entry = auditEntries[i];
  if (!entry) throw new Error("fixture missing");
  return render(
    <MemoryRouter>
      <table>
        <tbody>
          <AuditRow entry={entry} broken={broken} />
        </tbody>
      </table>
    </MemoryRouter>,
  );
}

describe("AuditRow", () => {
  it("shows seq, actor tag, surface, tool, outcome badge, plan id and hash prefix", () => {
    const { container } = row(1);
    expect(screen.getByText("42")).toBeTruthy();
    expect(container.querySelector("[data-kind=operator]")).not.toBeNull();
    expect(screen.getByText("web")).toBeTruthy();
    expect(screen.getByText("approve_plan")).toBeTruthy();
    expect(container.querySelector("[data-family=Outcome][data-state=succeeded]")).not.toBeNull();
    expect(screen.getByRole("link").textContent).toBe("plan-demo-0001");
    expect(screen.getByText("2ac4a9e0")).toBeTruthy();
  });

  it("uses the audit outcome family for allowed and refused", () => {
    expect(outcomeFamily("allowed")).toBe("Audit outcome");
    expect(outcomeFamily("refused")).toBe("Audit outcome");
    expect(outcomeFamily("succeeded")).toBe("Outcome");
    const { container } = row(2);
    expect(
      container.querySelector("[data-family='Audit outcome'][data-state=refused]"),
    ).not.toBeNull();
    expect(screen.getByText("(not approved)")).toBeTruthy();
  });

  it("shows an anonymous caller without a plan link", () => {
    const { container } = row(3);
    expect(container.querySelector("[data-kind=anonymous]")).not.toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("highlights the first broken row", () => {
    const { container } = row(0, true);
    expect(container.querySelector("[data-slot=audit-row]")?.getAttribute("data-broken")).toBe(
      "true",
    );
    expect(container.querySelector("[data-slot=audit-row]")?.className).toContain("bg-bg-broken");
  });
});

describe("IntegrityBanner", () => {
  it("says only 'Chain intact' for an intact chain", () => {
    render(<IntegrityBanner result={{ intact: true }} />);
    expect(screen.getByRole("status").textContent).toBe("Chain intact");
    expect(screen.getByRole("status").getAttribute("data-intact")).toBe("true");
  });

  it("names the first broken entry and the reason for a broken chain", () => {
    render(
      <IntegrityBanner result={{ intact: false, firstBrokenSeq: 12, reason: "hash mismatch" }} />,
    );
    expect(screen.getByRole("status").textContent).toBe("Broken at entry #12: hash mismatch");
    expect(screen.getByRole("status").getAttribute("data-intact")).toBe("false");
  });
});
