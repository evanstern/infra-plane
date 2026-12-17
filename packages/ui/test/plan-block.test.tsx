import type { ApprovalView, DisplayPart, PlanRawChange } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { DisplayBlock } from "../src/components/ds/display-blocks";
import {
  elapsedOf,
  PlanBlock,
  PlanBlockCompact,
  type PlanBlockCurrent,
  PlanRow,
  progressOf,
} from "../src/components/ds/plan-block";
import { PlanCard, RawChangeSection, rawChangeLines } from "../src/components/ds/plan-card";
import {
  chatDrillBrief,
  chatDrillSteps,
  chatPlanCompact,
  chatPlanDrill,
  chatPlanFull,
  chatPlanRow,
  planReboot,
} from "../src/lib/fixtures";

const NOW = Date.parse("2026-12-09T12:05:00Z");
const noop = () => undefined;

const approval = (overrides: Partial<ApprovalView> = {}): ApprovalView =>
  ({
    id: "approval-1",
    version: 1,
    createdAt: "2026-12-09T12:04:00Z",
    planId: "plan-demo-0051",
    decision: "approve",
    operator: { subject: "demo-operator", issuer: "x", displayName: "demo-operator" },
    planVersion: 1,
    decidedAt: "2026-12-09T12:04:00Z",
    via: "chat",
    ...overrides,
  }) as ApprovalView;

const drill = chatPlanDrill;
const cur = (
  c: Partial<PlanBlockCurrent> & Pick<PlanBlockCurrent, "status">,
): PlanBlockCurrent => ({
  version: 1,
  approval: null,
  ...c,
});

describe("PlanBlock", () => {
  it("opens on the brief: title, state, sentence, three facts and the rest behind a click (SC1)", async () => {
    render(<PlanBlock plan={drill} nowMs={NOW} onApprove={noop} onReject={noop} />);
    const block = document.querySelector("[data-slot=plan-block]") as HTMLElement;
    expect(screen.getByText("Restore drill: demo-web")).toBeTruthy();
    expect(screen.getByLabelText("Plan status: pending")).toBeTruthy();
    expect(within(block).getByText(/Restores last night's backup/)).toBeTruthy();
    const facts = within(block).getByText("Backup").closest("dl") as HTMLElement;
    expect(
      within(facts)
        .getAllByRole("term")
        .map((t) => t.textContent),
    ).toEqual(["Backup", "Into", "Touches"]);
    const more = document.querySelector("[data-slot=more-facts]") as HTMLDetailsElement;
    expect(more.open).toBe(false);
    await userEvent.click(screen.getByText("2 more facts"));
    expect(more.open).toBe(true);
    expect(screen.getByText("Takes")).toBeTruthy();
    expect(screen.getByText("Leaves")).toBeTruthy();
  });

  it("falls back to the target and the expected result without a brief", () => {
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={noop} onReject={noop} />);
    expect(document.querySelector("[data-slot=brief-sentence]")).toBeNull();
    expect(screen.getByText(/demo-web \(VMID 9001\) on node node-a/)).toBeTruthy();
    expect(screen.getByText(/Expected result: The VM restarts/)).toBeTruthy();
  });

  it("takes the brief from the plan as read when the payload had none", () => {
    render(
      <PlanBlock
        plan={chatPlanFull}
        current={cur({ status: "pending", brief: chatDrillBrief })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText("Restore drill: demo-web")).toBeTruthy();
  });

  it("foots with links to the plan page's tabs, and holds no raw change itself", () => {
    render(<PlanBlock plan={drill} nowMs={NOW} onApprove={noop} onReject={noop} />);
    const foot = document.querySelector("[data-slot=plan-foot]") as HTMLElement;
    const href = (name: RegExp) => within(foot).getByRole("link", { name }).getAttribute("href");
    expect(href(/5 steps/)).toBe("/plans/plan-demo-0041#steps");
    expect(href(/Exactly what will run/)).toBe("/plans/plan-demo-0041#raw");
    expect(href(/What it touches/)).toBe("/plans/plan-demo-0041#touches");
    expect(href(/Open the plan/)).toBe("/plans/plan-demo-0041");
    expect(within(foot).queryByRole("link", { name: "History" })).toBeNull();
    expect(document.querySelector("[data-slot=raw-change]")).toBeNull();
  });

  it("enables Approve without opening anything (ADR-0080)", async () => {
    const onApprove = vi.fn();
    render(<PlanBlock plan={drill} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    const approve = screen.getByRole("button", { name: /^Approve/ }) as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    await userEvent.click(approve);
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(drill.version);
  });

  it("keeps Approve disabled for a plan with a warning, and points to the plan page (spec 081 D11)", () => {
    const warned = {
      ...drill,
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
        plan={drill}
        current={cur({ status: "pending", version: 2 })}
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
    render(<PlanBlock plan={drill} nowMs={NOW} onApprove={onApprove} onReject={noop} />);
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("offers Approve and run, Approve only and Reject on a pending plan (ADR-0130)", async () => {
    const onApprove = vi.fn();
    const onApproveAndRun = vi.fn();
    render(
      <PlanBlock
        plan={drill}
        nowMs={NOW}
        onApprove={onApprove}
        onApproveAndRun={onApproveAndRun}
        onReject={noop}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Approve and run" }));
    expect(onApproveAndRun).toHaveBeenCalledExactlyOnceWith(drill.version);
    await userEvent.click(screen.getByRole("button", { name: "Approve only" }));
    expect(onApprove).toHaveBeenCalledExactlyOnceWith(drill.version);
  });

  it("approved by a runbook run: the settled line says with the runbook run's approval", () => {
    render(
      <PlanBlock
        plan={drill}
        current={cur({
          status: "approved",
          approval: approval({
            via: "runbook-run",
            runApprovalId: "urn:infra-plane:run-approval:1",
          } as never),
        })}
        nowMs={NOW}
        onApprove={noop}
        onRun={noop}
        onReject={noop}
      />,
    );
    expect(
      screen.getByText(/approved version 1 with the runbook run's approval, at /),
    ).toBeTruthy();
  });

  it("approved: says nothing has run, who approved, and runs from the block (SC2)", async () => {
    const onRun = vi.fn();
    render(
      <PlanBlock
        plan={drill}
        current={cur({ status: "approved", approval: approval() })}
        nowMs={NOW}
        onApprove={noop}
        onRun={onRun}
        runRefusal="The VM changed after this plan was made."
        onReject={noop}
      />,
    );
    expect(screen.getByText("Approved. Nothing has run yet.")).toBeTruthy();
    expect(screen.getByText(/approved version 1 in chat, at /)).toBeTruthy();
    expect(screen.getByText(/It was not run: The VM changed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(onRun).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "History" })).toBeTruthy();
  });

  it("shows the progress of a running plan: step n of m, its label, the steps done (SC2)", () => {
    render(
      <PlanBlock
        plan={drill}
        current={cur({ status: "applying", steps: chatDrillSteps(2, true) })}
        nowMs={NOW}
        onApprove={noop}
        onRun={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText("Step 3 of 5: Run the checks")).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "Steps done" });
    expect(bar.getAttribute("aria-valuenow")).toBe("2");
    expect(bar.getAttribute("aria-valuemax")).toBe("5");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/keeps running if you leave/)).toBeTruthy();
  });

  it("shows progress, not the band, while Run now is in flight", () => {
    render(
      <PlanBlock
        plan={drill}
        busy
        current={cur({ status: "approved", approval: approval(), steps: chatDrillSteps(0) })}
        nowMs={NOW}
        onApprove={noop}
        onRun={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText("Step 1 of 5: Restore the backup into a temporary VM")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  });

  it("finished: the outcome in words and the time it took", () => {
    render(
      <PlanBlock
        plan={drill}
        current={cur({
          status: "applied",
          outcome: "succeeded",
          outcomeMessage: "The backup restores and boots.",
          steps: chatDrillSteps(5).map((s, i) => ({
            ...s,
            startedAt: i === 0 ? "2026-12-09T12:00:00Z" : s.startedAt,
            endedAt: i === 4 ? "2026-12-09T12:11:42Z" : s.endedAt,
          })),
        })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    const done = document.querySelector("[data-slot=plan-finished]") as HTMLElement;
    expect(done.textContent).toBe("Done. The backup restores and boots. Took 11m.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("finished badly: says it failed, with the message", () => {
    render(
      <PlanBlock
        plan={drill}
        current={cur({ status: "applied", outcome: "failed", outcomeMessage: "No space left." })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText("It failed.")).toBeTruthy();
    expect(screen.getByText(/No space left\./)).toBeTruthy();
  });

  it("rejected: who and when, and that nothing ran", () => {
    render(
      <PlanBlock
        plan={drill}
        current={cur({ status: "rejected", approval: approval({ decision: "reject" }) })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    const line = document.querySelector("[data-slot=plan-settled]") as HTMLElement;
    expect(line.getAttribute("data-decision")).toBe("reject");
    expect(line.textContent).toMatch(/demo-operator.*rejected it at .*Nothing ran\./);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("lapsed and no longer valid read in words, with the reason and no button", () => {
    const { rerender } = render(
      <PlanBlock
        plan={drill}
        current={cur({ status: "expired" })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText("Lapsed.")).toBeTruthy();
    expect(screen.getByText(/Nobody approved it in time/)).toBeTruthy();
    rerender(
      <PlanBlock
        plan={drill}
        current={cur({ status: "expired", approval: approval() })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText(/approval ran out before the plan was run/)).toBeTruthy();
    rerender(
      <PlanBlock
        plan={drill}
        current={cur({ status: "invalid" })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.getByText("No longer valid.")).toBeTruthy();
    expect(screen.getByText(/Ask for a new plan/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers a destructive plan no approve or run control in any state (SC3)", () => {
    const destructive = { ...drill, destructive: true };
    const { rerender } = render(
      <PlanBlock plan={destructive} nowMs={NOW} onApprove={noop} onRun={noop} onReject={noop} />,
    );
    expect(screen.getByText(/Review and approve on the plan page/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <PlanBlock
        plan={destructive}
        current={cur({ status: "approved", approval: approval() })}
        busy
        nowMs={NOW}
        onApprove={noop}
        onRun={noop}
        onReject={noop}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Run it on the plan page" })).toBeTruthy();
  });

  it("sends an approved plan with no run callback to its plan page to run", () => {
    render(
      <PlanBlock
        plan={drill}
        current={cur({ status: "approved", approval: approval() })}
        nowMs={NOW}
        onApprove={noop}
        onReject={noop}
      />,
    );
    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
    expect(screen.getByRole("link", { name: "Run it on the plan page" })).toBeTruthy();
  });
});

describe("progressOf and elapsedOf", () => {
  it("counts done steps and finds the running one", () => {
    const p = progressOf(chatDrillSteps(2, true));
    expect(p.done).toBe(2);
    expect(p.total).toBe(5);
    expect(p.current?.index).toBe(2);
  });
  it("is null without times, and under a second", () => {
    expect(elapsedOf(chatDrillSteps(0))).toBeNull();
    const quick = chatDrillSteps(1).map((s) => ({
      ...s,
      startedAt: "2026-12-09T12:00:00Z",
      endedAt: "2026-12-09T12:00:00Z",
    }));
    expect(elapsedOf(quick)).toBeNull();
  });
  it("says a minute and a half as 1m", () => {
    const steps = chatDrillSteps(1).map((s) => ({
      ...s,
      startedAt: "2026-12-09T12:00:00Z",
      endedAt: "2026-12-09T12:01:30Z",
    }));
    expect(elapsedOf(steps)).toBe("1m");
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

describe("PlanBlock with a tainted plan (spec 173 D8)", () => {
  const taint = {
    taint: "tainted",
    reasons: [
      { stage: "tool_result", code: "instruction-in-data", message: "Orders to the assistant." },
    ],
  } as never;

  it("disables the approving buttons and links the plan page as Open to review", () => {
    const plan = { ...chatPlanFull, taint } as typeof chatPlanFull;
    render(<PlanBlock plan={plan} nowMs={NOW} onApprove={noop} onReject={noop} />);
    const link = screen.getByRole("link", { name: /Open to review/ });
    expect(link.getAttribute("href")).toBe(plan.planPath);
    for (const b of document.querySelectorAll("[data-slot=plan-actions] button")) {
      if (b.textContent?.match(/Approve/)) expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("a plan without a taint shows no such link", () => {
    render(<PlanBlock plan={chatPlanFull} nowMs={NOW} onApprove={noop} onReject={noop} />);
    expect(screen.queryByRole("link", { name: /Open to review/ })).toBeNull();
  });
});

describe("PlanCard with a tainted plan (spec 173 D8)", () => {
  it("shows the guard's reasons above the approve control, and none on a clean plan", () => {
    const taint = {
      taint: "tainted" as const,
      reasons: [{ code: "instruction-in-data", message: "Orders to the assistant." }],
    };
    const { unmount } = render(
      <MemoryRouter>
        <PlanCard plan={{ ...planReboot, taint }} nowMs={NOW} onApprove={noop} />
      </MemoryRouter>,
    );
    const note = document.querySelector("[data-slot=plan-taint]") as HTMLElement;
    expect(within(note).getByText("The guard flagged this plan")).toBeTruthy();
    expect(within(note).getByText("Orders to the assistant.")).toBeTruthy();
    const actions = document.querySelector("[data-slot=plan-actions]") as HTMLElement;
    expect(note.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    render(
      <MemoryRouter>
        <PlanCard plan={planReboot} nowMs={NOW} onApprove={noop} />
      </MemoryRouter>,
    );
    expect(document.querySelector("[data-slot=plan-taint]")).toBeNull();
  });
});
