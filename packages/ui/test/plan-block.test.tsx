import type { ApprovalView, DisplayPart, PlanRawChange } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DisplayBlock } from "../src/components/ds/display-blocks";
import { PlanBlock, PlanBlockCompact, PlanRow } from "../src/components/ds/plan-block";
import { PlanCard, RawChangeSection, rawChangeLines } from "../src/components/ds/plan-card";
import {
  blastRadiusSix,
  chatPlanCompact,
  chatPlanFull,
  chatPlanRow,
  planReboot,
} from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const noop = () => undefined;

describe("PlanBlock", () => {
  it("enables Approve without opening the raw change, which stays closed by default (ADR-0080)", () => {
    const onApprove = vi.fn();
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    const approve = screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    expect(screen.queryByText(/Open the raw change to enable Approve/)).toBeNull();
    // The raw change is closed, and its section shows the first lines of the change.
    const section = document.querySelector('[data-slot="raw-change"]') as HTMLElement;
    expect(section.getAttribute("data-open")).toBe("false");
    expect(screen.getByText(/\$ qm reboot 9001/)).toBeTruthy();
  });

  it("approves from a click on Approve alone", async () => {
    const onApprove = vi.fn();
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    await userEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(chatPlanFull.version);
  });

  it("opens the raw change on a click and shows labelled params", async () => {
    const withParams = {
      ...chatPlanFull,
      rawChange: {
        action: "snapshot.create" as const,
        params: { name: "before-change", keepMemory: false },
        steps: [
          {
            index: 0,
            kind: "snapshot.create" as const,
            params: { name: "before-change", keepMemory: false },
          },
        ],
      },
    };
    render(<PlanBlock plan={withParams} nowMs={NOW} onApprove={vi.fn()} onReject={noop} />);
    await userEvent.click(screen.getByText("The raw change"));
    const section = document.querySelector('[data-slot="raw-change"]') as HTMLElement;
    expect(section.getAttribute("data-open")).toBe("true");
    const dts = within(section)
      .getAllByRole("term")
      .map((t) => t.textContent);
    expect(dts).toContain("keepMemory");
    expect(within(section).getAllByText("false").length).toBeGreaterThan(0);
  });

  it("keeps Approve disabled for a plan with a warning, and points to the plan page (spec 081 D11)", async () => {
    const warned = {
      ...chatPlanFull,
      warnings: [{ code: "backup.too-big", message: "The backup is estimated at 250.0 GB." }],
    };
    render(<PlanBlock plan={warned} nowMs={NOW} onApprove={vi.fn()} onReject={noop} />);
    expect((screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/Open the plan page to approve it/)).toBeTruthy();
  });

  it("approves the version it showed, and rejects", async () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    render(
      <PlanBlock
        plan={chatPlanFull}
        current={{ status: "pending", version: 2, approval: null }}
        nowMs={NOW}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(2);
    await userEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("binds no global shortcut: cmd+Enter approves nothing", async () => {
    const onApprove = vi.fn();
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("settles to one line naming who approved which version, where and when", () => {
    const approval: ApprovalView = {
      id: "approval-1",
      version: 1,
      createdAt: "2026-12-09T12:04:00Z",
      planId: "plan-demo-0041",
      decision: "approve",
      operator: { subject: "demo-operator", issuer: "x", displayName: "demo-operator" },
      planVersion: 1,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "chat",
    } as ApprovalView;
    render(
      <PlanBlock
        plan={chatPlanFull}
        current={{ status: "approved", version: 1, approval }}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    const line = screen.getByText(/approved plan-demo-0041 version 1 in chat/);
    expect(line.textContent).toContain("at ");
    expect(screen.getByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("offers Approve and run, Approve only and Reject on a pending plan (ADR-0130)", async () => {
    const onApprove = vi.fn();
    const onApproveAndRun = vi.fn();
    render(
      <PlanBlock
        plan={chatPlanFull}
        nowMs={NOW}
        onApprove={onApprove}
        onApproveAndRun={onApproveAndRun}
        onReject={noop}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Approve and run" }));
    expect(onApproveAndRun).toHaveBeenCalledExactlyOnceWith(chatPlanFull.version);
    await userEvent.click(screen.getByRole("button", { name: "Approve only" }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(chatPlanFull.version);
    expect(screen.queryByText(/second step, on the plan page/)).toBeNull();
  });

  it("shows the band with Run now for an approved plan, and the refusal's reason", async () => {
    const onRun = vi.fn();
    const approval = {
      id: "approval-1",
      decision: "approve",
      operator: { subject: "demo-operator", issuer: "x", displayName: "demo-operator" },
      planVersion: 1,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "chat",
    } as unknown as ApprovalView;
    render(
      <PlanBlock
        plan={chatPlanFull}
        current={{ status: "approved", version: 1, approval }}
        nowMs={NOW}
        onApprove={noop}
        onRun={onRun}
        runRefusal="The VM changed after this plan was made."
        onReject={noop}
      />,
    );
    expect(screen.getByText(/It was not run: The VM changed/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(onRun).toHaveBeenCalledOnce();
  });

  it("sends a destructive approved plan to its plan page to run", () => {
    render(
      <PlanBlock
        plan={{ ...chatPlanFull, destructive: true }}
        current={{ status: "approved", version: 1, approval: null }}
        nowMs={NOW}
        onApprove={noop}
        onRun={vi.fn()}
        onReject={noop}
      />,
    );
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
    expect(screen.getByRole("link", { name: "Run it on the plan page" })).toBeTruthy();
  });
});

describe("PlanBlockCompact", () => {
  it("shows the amber band, the first loss line and a link, and no approve control", () => {
    const { container } = render(<PlanBlockCompact plan={chatPlanCompact} />);
    expect(screen.getByRole("heading", { name: "Destructive action" })).toBeTruthy();
    expect(screen.getByText(/Everything since snapshot before-upgrade is lost/)).toBeTruthy();
    expect(screen.getByText(/Review and approve on the plan page/)).toBeTruthy();
    expect(container.querySelector("a[href='/plans/plan-demo-0043']")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("[data-slot=approve-guard]")).toBeNull();
  });
});

describe("PlanRow", () => {
  it("is one line with Open, and expands in place", async () => {
    const onOpen = vi.fn();
    render(
      <PlanRow plan={chatPlanRow} onOpen={onOpen}>
        <p>the full block</p>
      </PlanRow>,
    );
    expect(screen.getAllByText("plan-demo-0042").length).toBeGreaterThan(0);
    expect(screen.getByText("Create a snapshot of demo-db")).toBeTruthy();
    expect(screen.getByText(/demo-db \(VMID 9002\)/)).toBeTruthy();
    expect(screen.queryByText("the full block")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Open/ }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.getByText("the full block")).toBeTruthy();
  });
});

describe("the display registry", () => {
  const part = (payload: unknown): DisplayPart =>
    ({
      id: "display-1",
      handle: null,
      kind: "plan",
      caption: "x",
      cap: null,
      fallbackText: "Reboot demo-web. Plan plan-demo-0041, pending.",
      asOf: "2026-12-09T12:00:00Z",
      openFullSize: null,
      payload,
    }) as DisplayPart;

  it("draws each plan variant, with no generic frame around a row or a compact block", () => {
    const { container, rerender } = render(<DisplayBlock part={part(chatPlanFull)} />);
    expect(container.querySelector("[data-slot=plan-block]")).toBeTruthy();
    rerender(<DisplayBlock part={part(chatPlanRow)} />);
    expect(container.querySelector("[data-slot=plan-row]")).toBeTruthy();
    expect(container.querySelector("[data-slot=display-block]")).toBeNull();
    rerender(<DisplayBlock part={part(chatPlanCompact)} />);
    expect(container.querySelector("[data-slot=plan-block-compact]")).toBeTruthy();
  });

  it("reads a plan payload it cannot parse as its fallback text", () => {
    render(<DisplayBlock part={part({ variant: "future" })} />);
    expect(screen.getByText(/Reboot demo-web\. Plan plan-demo-0041/)).toBeTruthy();
  });
});

describe("PlanCard raw change", () => {
  const raw = {
    action: "vm.reboot" as const,
    params: {},
    steps: [{ index: 0, kind: "vm.reboot" as const, params: {} }],
  };
  it("shows the raw change in the Exactly what will run tab on the plan page", async () => {
    render(
      <MemoryRouter>
        <PlanCard plan={{ ...planReboot, rawChange: raw }} nowMs={NOW} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("tab", { name: "Exactly what will run" }));
    const section = screen.getByRole("heading", { name: "The raw change" }).closest("section");
    expect(section).toBeTruthy();
    expect(within(section as HTMLElement).getByText(/Raw action:/)).toBeTruthy();
  });

  it("says approved in chat when the approval came from chat", async () => {
    const approval = {
      id: "a",
      version: 1,
      createdAt: "2026-12-09T12:04:00Z",
      planId: "p",
      decision: "approve",
      operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
      planVersion: 3,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "chat",
    } as never;
    render(
      <MemoryRouter>
        <PlanCard plan={{ ...planReboot, status: "approved", approval }} nowMs={NOW} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByText(/approved in chat/)).toBeTruthy();
  });

  it("says approved with the runbook run when the run's one approval covered the plan", async () => {
    const approval = {
      id: "a",
      version: 1,
      createdAt: "2026-12-09T12:04:00Z",
      planId: "p",
      decision: "approve",
      operator: { subject: "s", issuer: "i", displayName: "demo-operator" },
      planVersion: 3,
      decidedAt: "2026-12-09T12:04:00Z",
      via: "runbook-run",
      runApprovalId: "urn:infra-plane:run-approval:1",
    } as never;
    render(
      <MemoryRouter>
        <PlanCard plan={{ ...planReboot, status: "approved", approval }} nowMs={NOW} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByText(/approved with the runbook run/)).toBeTruthy();
  });
});

describe("PlanBlock blast radius", () => {
  it("collapses the list after five rows", async () => {
    render(
      <PlanBlock
        plan={{ ...chatPlanFull, blastRadius: blastRadiusSix }}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByRole("heading", { name: "Blast radius: 6" })).toBeTruthy();
    expect(screen.queryByText("Proxy")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show all 6" }));
    expect(screen.getByText("Proxy")).toBeTruthy();
  });

  it("shows no section when the payload has none", () => {
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={noop} onReject={noop} />);
    expect(screen.queryByText(/Blast radius/)).toBeNull();
  });
});

describe("raw change formatting (spec 093 D3)", () => {
  const raw: PlanRawChange = {
    action: "snapshot.delete",
    params: {
      name: "before-change",
      count: 3,
      live: true,
      note: null,
      few: ["a", "b", "c"],
      many: ["a", "b", "c", "d"],
      nested: { size: 2, deep: { x: 1 }, tags: ["p", "q"] },
    },
    steps: [{ index: 0, kind: "snapshot.delete", params: { names: ["s1", "s2"] } }],
  };

  it("lists each key as a label with a formatted value, in key order", () => {
    render(<RawChangeSection raw={raw} />);
    const section = document.querySelector('[data-slot="raw-change"]') as HTMLElement;
    const list = section.querySelector('dl[aria-label="Raw action parameters"]') as HTMLElement;
    const terms = within(list)
      .getAllByRole("term")
      .map((t) => t.textContent);
    expect(terms.slice(0, 7)).toEqual(["name", "count", "live", "note", "few", "many", "nested"]);
    const value = (key: string) =>
      within(list).getByText(key, { selector: "dt" }).nextElementSibling as HTMLElement;
    expect(value("name").textContent).toBe("before-change");
    expect(value("count").textContent).toBe("3");
    expect(value("live").textContent).toBe("true");
    expect(value("note").textContent).toBe("none");
    expect(value("few").textContent).toBe("a, b, c");
    // Longer than three: one per line.
    expect(
      within(value("many"))
        .getAllByRole("listitem")
        .map((i) => i.textContent),
    ).toEqual(["a", "b", "c", "d"]);
    // One level of nesting becomes a sub-list; the next level is compact JSON.
    const nested = value("nested");
    expect(
      within(nested).getByText("size", { selector: "dt" }).nextElementSibling?.textContent,
    ).toBe("2");
    expect(
      within(nested).getByText("deep", { selector: "dt" }).nextElementSibling?.textContent,
    ).toBe('{"x":1}');
    expect(
      within(nested).getByText("tags", { selector: "dt" }).nextElementSibling?.textContent,
    ).toBe("p, q");
    // No single JSON line of the whole params.
    expect(screen.queryByText(/\{"name":"before-change"/)).toBeNull();
  });

  it("builds the preview lines as key: value, nested keys indented", () => {
    const lines = rawChangeLines(raw);
    expect(lines.slice(0, 8)).toEqual([
      "snapshot.delete",
      "name: before-change",
      "count: 3",
      "live: true",
      "note: none",
      "few: a, b, c",
      "many: a, b, c, d",
      "nested:",
    ]);
    expect(lines).toContain("  size: 2");
    expect(lines).toContain('  deep: {"x":1}');
    expect(lines).toContain("step 1: snapshot.delete");
    expect(lines).toContain("  names: s1, s2");
  });

  it("keeps the adapter's command verbatim in the preview and the body", () => {
    expect(rawChangeLines({ ...raw, command: "qm reboot 9001" })).toEqual(["$ qm reboot 9001"]);
  });

  it("names where the raw change was read from (spec 123, I7)", () => {
    render(
      <RawChangeSection raw={raw} source="Read from the stored plan, not from any summary." />,
    );
    expect(screen.getByText("Read from the stored plan, not from any summary.")).toBeTruthy();
  });

  it("shows the first lines as key: value while collapsed", () => {
    render(<RawChangeSection raw={raw} mode="collapsed" />);
    const peek = document.querySelector('[data-slot="raw-peek"]') as HTMLElement;
    expect(peek.textContent).toContain("name: before-change");
    expect(peek.textContent).toContain("…");
  });
});
