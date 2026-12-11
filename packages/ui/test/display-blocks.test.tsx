import type { DisplayPart } from "@infra-plane/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BlockFrame } from "../src/components/ds/block-frame";
import { DisplayBlock, displayRegistry } from "../src/components/ds/display-blocks";
import { ToolRow, type ToolStep } from "../src/components/ds/tool-steps";

const frame = {
  id: "display-call-1",
  handle: "S1",
  caption: "VMs on node-example-01",
  cap: null,
  fallbackText: "plain text of the block",
  asOf: "2026-12-10T10:00:00.000Z",
  openFullSize: null,
};

const table: DisplayPart = {
  ...frame,
  kind: "table",
  payload: {
    columns: [
      { key: "vmid", label: "VM", type: "number" },
      { key: "name", label: "Name", type: "text" },
      { key: "status", label: "Status", type: "state" },
    ],
    rows: [
      { vmid: 9001, name: "vm-example-01", status: "running" },
      { vmid: 9002, name: "vm-example-02", status: "stopped" },
    ],
  },
};

describe("DisplayBlock", () => {
  it("renders a table with numbers right-aligned in mono and states as pills", () => {
    const { container } = render(<DisplayBlock part={table} />);
    const cells = container.querySelectorAll("tbody tr:first-child td");
    expect(cells[0]?.className).toContain("text-right");
    expect(cells[0]?.querySelector(".mono")?.textContent).toBe("9001");
    const pills = container.querySelectorAll("[data-slot=status-badge]");
    expect([...pills].map((p) => p.textContent)).toEqual(["running", "stopped"]);
    expect(container.querySelector("thead tr")?.className).toContain("bg-bg-sunken");
  });

  it("shows a state no family names as outlined text, not a guessed pill", () => {
    const part = {
      ...table,
      payload: {
        columns: [{ key: "s", label: "S", type: "state" }],
        rows: [{ s: "weird-state" }],
      },
    } as DisplayPart;
    const { container } = render(<DisplayBlock part={part} />);
    expect(container.querySelector("[data-slot=status-badge]")).toBeNull();
    expect(screen.getByText("weird-state")).toBeTruthy();
  });

  it("shows the cap line with a link, the source chip and Open full size", () => {
    render(
      <DisplayBlock
        part={{ ...table, cap: { shown: 200, total: 1240 }, openFullSize: "/vms" } as DisplayPart}
      />,
    );
    const cap = document.querySelector("[data-slot=block-cap]");
    expect(cap?.textContent).toBe(
      "Showing 200 of 1,240 rows. Open the full page with this filter.",
    );
    expect(cap?.querySelector("a")?.getAttribute("href")).toBe("/vms");
    expect(document.querySelector("[data-slot=citation-chip]")?.textContent).toContain("S1");
    expect(document.querySelector("[data-slot=block-open]")?.getAttribute("href")).toBe("/vms");
  });

  it("omits the link and the cap line when there is no page or no cut", () => {
    render(<DisplayBlock part={table} />);
    expect(document.querySelector("[data-slot=block-cap]")).toBeNull();
    expect(document.querySelector("[data-slot=block-open]")).toBeNull();
  });

  it("renders an entity with pills and facts as a definition list", () => {
    const part: DisplayPart = {
      ...frame,
      kind: "entity",
      payload: {
        kind: "vm",
        name: "vm-example-01",
        placement: "node-example-01",
        pills: [{ label: "status", state: "running" }],
        facts: [
          { label: "CPU count", value: 4 },
          { label: "Lock", value: null },
        ],
      },
    };
    const { container } = render(<DisplayBlock part={part} />);
    expect(container.querySelector("[data-slot=status-badge]")?.textContent).toBe("running");
    expect([...container.querySelectorAll("dt")].map((d) => d.textContent)).toEqual([
      "CPU count",
      "Lock",
    ]);
    expect(container.querySelector("dd")?.textContent).toBe("4");
  });

  it("renders a log in the log well", () => {
    const part: DisplayPart = {
      ...frame,
      kind: "log",
      payload: { lines: [{ at: null, text: "starting task" }] },
    };
    render(<DisplayBlock part={part} />);
    expect(screen.getByRole("log")).toBeTruthy();
    expect(screen.getByText("starting task")).toBeTruthy();
  });

  it("renders steps as tool rows", () => {
    const part: DisplayPart = {
      ...frame,
      kind: "steps",
      payload: {
        steps: [
          {
            callId: "c1",
            operation: "get_vm",
            arguments: {},
            state: "succeeded",
            durationMs: 5,
            summary: "ok",
            handle: "S1",
          },
        ],
      },
    };
    render(<DisplayBlock part={part} />);
    expect(screen.getByText("get_vm")).toBeTruthy();
  });

  it("falls back to the text of an unknown kind, as text and never as markup", () => {
    const part = {
      ...frame,
      kind: "heatmap",
      fallbackText: "<img src=x onerror=alert(1)> row one",
      payload: { anything: true },
    } as DisplayPart;
    const { container } = render(<DisplayBlock part={part} />);
    const pre = container.querySelector("pre[data-slot=display-fallback]");
    expect(pre?.textContent).toBe("<img src=x onerror=alert(1)> row one");
    expect(container.querySelector("img")).toBeNull();
  });

  it("falls back to the text when a known kind's payload does not fit", () => {
    const part = { ...table, payload: { nope: 1 } } as DisplayPart;
    const { container } = render(<DisplayBlock part={part} />);
    expect(container.querySelector("pre[data-slot=display-fallback]")?.textContent).toBe(
      "plain text of the block",
    );
  });

  it("does not look up inherited names as kinds", () => {
    const part = { ...frame, kind: "constructor", payload: null } as DisplayPart;
    const { container } = render(<DisplayBlock part={part} />);
    expect(container.querySelector("pre[data-slot=display-fallback]")).toBeTruthy();
  });

  it("sets payload strings as text", () => {
    const part = {
      ...table,
      caption: "<b>bold</b>",
      payload: {
        columns: [{ key: "name", label: "Name", type: "text" }],
        rows: [{ name: "<script>x</script>" }],
      },
    } as DisplayPart;
    const { container } = render(<DisplayBlock part={part} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("<script>x</script>")).toBeTruthy();
  });

  it("registers the kinds this version draws", () => {
    expect(Object.keys(displayRegistry).sort()).toEqual([
      "chart",
      "diagram",
      "diff",
      "entity",
      "log",
      "plan",
      "stat",
      "steps",
      "table",
    ]);
  });
});

describe("BlockFrame", () => {
  it("is a labelled figure with the kind and caption", () => {
    render(
      <BlockFrame kind="table" caption="A caption">
        body
      </BlockFrame>,
    );
    expect(screen.getByRole("figure", { name: "table: A caption" })).toBeTruthy();
  });
});

describe("ToolRow raw result", () => {
  const step: ToolStep = {
    callId: "c1",
    operation: "get_vm",
    arguments: { vmid: 9001 },
    state: "succeeded",
    durationMs: 5,
    summary: "ok",
    handle: "S1",
    rawResult: '{"vm":{"name":"<b>vm-example-01</b>"}}',
  };

  it("opens the raw result on demand, as text", async () => {
    const user = userEvent.setup();
    const { container } = render(<ToolRow n={1} step={step} />);
    const btn = screen.getByRole("button", { name: "Raw result" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("[data-slot=tool-row-raw-result]")).toBeNull();
    await user.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("[data-slot=tool-row-raw-result]")?.textContent).toBe(
      step.rawResult,
    );
    expect(container.querySelector("b")).toBeNull();
  });

  it("shows no disclosure for a step without a raw result", () => {
    render(<ToolRow n={1} step={{ ...step, rawResult: undefined }} />);
    expect(screen.queryByRole("button", { name: "Raw result" })).toBeNull();
  });
});
