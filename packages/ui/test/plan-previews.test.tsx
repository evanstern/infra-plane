import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PlanBlock } from "../src/components/ds/plan-block";
import { PlanCard } from "../src/components/ds/plan-card";
import { PlanPreviews, parseUnifiedDiff } from "../src/components/ds/plan-previews";
import { chatPlanFull, planReboot, planStackDeploy } from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");

describe("parseUnifiedDiff", () => {
  it("reads files, hunks and line kinds, and keeps a leading note", () => {
    const parsed = parseUnifiedDiff(
      [
        "No earlier deploy is recorded, so every declared line is shown as added.",
        "--- /dev/null",
        "+++ b/shop/compose.yaml",
        "@@ -0,0 +1,2 @@",
        "+services:",
        "+  web: {}",
        "--- a/blog/compose.yaml",
        "+++ b/blog/compose.yaml",
        "@@ -1,2 +1,2 @@",
        " services:",
        "-  old: {}",
        "+  new: {}",
      ].join("\n"),
    );
    expect(parsed.notes).toEqual([
      "No earlier deploy is recorded, so every declared line is shown as added.",
    ]);
    expect(parsed.files.map((f) => f.file)).toEqual(["shop/compose.yaml", "blog/compose.yaml"]);
    expect(parsed.files[1]?.hunks[0]?.lines).toEqual([
      { kind: "context", text: "services:" },
      { kind: "removed", text: "  old: {}" },
      { kind: "added", text: "  new: {}" },
    ]);
  });

  it("gives no files for text with no file header", () => {
    expect(parseUnifiedDiff("changed: [host]\nok: [host]").files).toEqual([]);
  });
});

describe("PlanPreviews", () => {
  it("shows a diff for compose-diff and the failure in place of a failed preview", () => {
    render(<PlanPreviews previews={planStackDeploy.previews ?? []} />);
    const compose = screen.getByRole("region", { name: "Compose diff" });
    expect(within(compose).getByText("shop/compose.yaml")).toBeTruthy();
    expect(
      within(compose).getByText(/image: registry\.example\.internal\/shop\/web:4\.2\.0/),
    ).toBeTruthy();
    const check = screen.getByRole("region", { name: "Check-mode diff" });
    expect(within(check).getByRole("status").textContent).toContain(
      "the check mode exited with status 2",
    );
    expect(within(check).getByRole("status").textContent).toContain("can still be approved");
  });

  it("shows a dry run and non-diff check output as plain text, and says when it was cut", () => {
    render(
      <PlanPreviews
        previews={[
          { kind: "dry-run", ok: true, text: "would pull 2 images", error: null, truncated: true },
          { kind: "check-diff", ok: true, text: "changed: [h]", error: null, truncated: false },
        ]}
      />,
    );
    expect(screen.getByText("would pull 2 images")).toBeTruthy();
    expect(screen.getByText("changed: [h]")).toBeTruthy();
    expect(screen.getByText("This preview was cut at 200 KB.")).toBeTruthy();
  });

  it("renders nothing without previews", () => {
    const { container } = render(<PlanPreviews previews={[]} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("PlanCard, stack.deploy", () => {
  it("shows the revision pair, the previews, the command and no destructive band", async () => {
    render(
      <MemoryRouter>
        <PlanCard plan={planStackDeploy as never} nowMs={NOW} />
      </MemoryRouter>,
    );
    expect(document.querySelector('[data-slot="revision-pair"]')?.textContent).toBe(
      "9f2c41ab77d0 → 3c7d09e8f1a2",
    );
    await userEvent.click(screen.getByRole("tab", { name: "Exactly what will run" }));
    expect(screen.getByRole("region", { name: "Compose diff" })).toBeTruthy();
    expect(
      screen.getByText("demo-runner deploy demo-docker-01/shop at 3c7d09e8f1a24b56"),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Destructive action" })).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: /^Checks/ }));
    expect(
      screen.getByText("Apply is refused if the stack no longer matches this state."),
    ).toBeTruthy();
  });

  it("shows no previews section on a plan without previews", () => {
    render(
      <MemoryRouter>
        <PlanCard plan={planReboot as never} nowMs={NOW} />
      </MemoryRouter>,
    );
    expect(document.querySelector('[data-slot="plan-previews"]')).toBeNull();
  });
});

describe("PlanBlock in chat, with previews", () => {
  it("shows the previews of a stack plan between the blast radius and the raw change", () => {
    render(
      <MemoryRouter>
        <PlanBlock
          plan={{ ...chatPlanFull, previews: planStackDeploy.previews ?? [] }}
          nowMs={NOW}
          onApprove={() => undefined}
          onReject={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("region", { name: "Compose diff" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Check-mode diff" })).toBeTruthy();
  });
});

describe("network previews (spec 074)", () => {
  it("shows a route-diff per file and a record-table as rows", () => {
    render(
      <PlanPreviews
        previews={[
          {
            kind: "route-diff",
            ok: true,
            truncated: false,
            error: null,
            text: [
              "--- a/ip-wiki.yml",
              "+++ b/ip-wiki.yml",
              "@@ -1,1 +1,1 @@",
              '-target: "http://192.0.2.1:80"',
              '+target: "http://192.0.2.2:80"',
            ].join("\n"),
          },
          {
            kind: "record-table",
            ok: true,
            truncated: false,
            error: null,
            text: [
              "add\twiki.example.internal\tA\t\t192.0.2.30",
              "change\tshop.example.internal\tA\t192.0.2.1\t192.0.2.2",
              "remove\told.example.internal\tA\t192.0.2.9\t",
            ].join("\n"),
          },
        ]}
      />,
    );
    const routes = screen.getByRole("region", { name: "Route diff" });
    expect(within(routes).getByText("ip-wiki.yml")).toBeTruthy();
    const dns = screen.getByRole("region", { name: "DNS records" });
    const rows = within(dns).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows[1]?.getAttribute("data-op")).toBe("add");
    expect(within(rows[2] as HTMLElement).getByText("192.0.2.2")).toBeTruthy();
    expect(rows[3]?.getAttribute("data-op")).toBe("remove");
  });
});

describe("the iac-plan preview (spec 076)", () => {
  const preview = (text: string) => ({
    kind: "iac-plan" as const,
    ok: true,
    text,
    error: null,
    truncated: false,
  });

  it("shows the counts and one row per address", () => {
    const { container } = render(
      <PlanPreviews previews={[preview("create\texample_vm.web\ncreate\texample_vm.db")]} />,
    );
    expect(container.querySelector('[data-slot="iac-plan-counts"]')?.textContent).toBe(
      "2 to add, 0 to change, 0 to destroy",
    );
    expect(container.querySelectorAll('[data-slot="iac-plan-table"] tbody tr')).toHaveLength(2);
    expect(container.querySelector('[data-slot="iac-plan-risky"]')).toBeNull();
  });

  it("marks a destroy or a replace as risky, with the amber marker, in the row and above the table", () => {
    const { container } = render(
      <PlanPreviews
        previews={[
          preview("create\texample_vm.web\ndelete\texample_vm.old\nreplace\texample_vm.x"),
        ]}
      />,
    );
    expect(container.querySelector('[data-slot="iac-plan-counts"]')?.textContent).toBe(
      "1 to add, 0 to change, 1 to destroy, 1 to replace",
    );
    const risky = container.querySelector('[data-slot="iac-plan-risky"]');
    expect(risky?.textContent).toMatch(/destroys or replaces/);
    const rows = [...container.querySelectorAll('[data-slot="iac-plan-table"] tbody tr')];
    expect(rows.map((r) => r.getAttribute("data-risky"))).toEqual([null, "true", "true"]);
    expect(within(rows[1] as HTMLElement).getByText("destructive")).toBeTruthy();
  });
});
