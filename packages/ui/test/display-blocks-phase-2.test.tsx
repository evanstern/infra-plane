import type { DisplayPart } from "@infra-plane/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CHART_SERIES,
  CHART_THRESHOLD_STROKE,
  ChartBlock,
  chartRows,
  fmtSpanTick,
} from "../src/components/ds/chart-block";
import {
  DIAGRAM_NARROW_PX,
  DiagramBlock,
  directionFor,
  layoutDiagram,
} from "../src/components/ds/diagram-block";
import { DIFF_FOLD_LINES } from "../src/components/ds/diff-block";
import { DisplayBlock } from "../src/components/ds/display-blocks";

const frame = {
  id: "display-call-1",
  handle: "S1",
  caption: "A block",
  cap: null,
  fallbackText: "plain text of the block",
  asOf: "2026-12-10T10:00:00.000Z",
  openFullSize: null,
};

const GiB = 1024 ** 3;
const chart: DisplayPart = {
  ...frame,
  kind: "chart",
  payload: {
    series: [
      {
        label: "Backup size",
        points: [
          { t: "2026-12-01T00:00:00.000Z", v: 10 * GiB },
          { t: "2026-12-02T00:00:00.000Z", v: 12 * GiB },
        ],
      },
      {
        label: "Previous",
        points: [
          { t: "2026-12-01T00:00:00.000Z", v: 9 * GiB },
          { t: "2026-12-02T00:00:00.000Z", v: 10 * GiB },
        ],
      },
    ],
    threshold: { label: "Quota", value: 20 * GiB },
    unit: "bytes",
    lastValueText: "12884901888 bytes",
    table: {
      columns: [
        { key: "t", label: "Time", type: "time" },
        { key: "v", label: "Size (bytes)", type: "number" },
      ],
      rows: [{ t: "2026-12-02T00:00:00.000Z", v: 12 * GiB }],
    },
  },
};

const stat: DisplayPart = {
  ...frame,
  kind: "stat",
  payload: {
    stats: [
      { label: "running", value: 7 },
      { label: "stopped", value: 2 },
      { label: "paused", value: 1 },
      { label: "other", value: 1200 },
    ],
  },
};

const diffLines = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    sign: i % 2 === 0 ? ("-" as const) : ("+" as const),
    key: `k${i}`,
    value: i,
    text: `${i % 2 === 0 ? "-" : "+"} k${i}: ${i}`,
  }));
const diff = (n: number): DisplayPart => ({
  ...frame,
  openFullSize: "/vms/9001",
  kind: "diff",
  payload: {
    left: { label: "vm-example-01 earlier", handle: "S1", asOf: frame.asOf },
    right: { label: "vm-example-01 now", handle: "S2", asOf: frame.asOf },
    lines: diffLines(n),
    unchanged: 5,
  },
});

const diagramPayload = {
  nodes: [
    { id: "n1", label: "node-example-01", kind: "node" },
    { id: "v1", label: "vm-example-01", kind: "vm", state: "running" },
    { id: "v2", label: "vm-example-02", kind: "vm", state: "stopped" },
  ],
  edges: [
    { from: "n1", to: "v1", label: "hosts" },
    { from: "n1", to: "v2", label: "hosts" },
  ],
  direction: "LR" as const,
};
const diagram: DisplayPart = { ...frame, kind: "diagram", payload: diagramPayload };

/** What keeps a block inside a 400 px frame: the frame clips, the body can shrink. */
const staysInFrame = (container: HTMLElement) => {
  const f = container.querySelector("[data-slot=display-block]");
  expect(f?.className).toContain("max-w-full");
  expect(f?.className).toContain("overflow-hidden");
  expect(container.querySelector("[data-slot=block-body]")?.className).toContain("min-w-0");
};

describe("chart axis labels", () => {
  it("labels the time of day (UTC) for a series within a day or two, days beyond", () => {
    expect(fmtSpanTick("2026-12-12T03:30:00.000Z", 0)).toBe("03:30");
    expect(fmtSpanTick("2026-12-12T03:30:00.000Z", 7 * 86_400_000)).toBe("12-12");
  });
});

describe("chart block", () => {
  it("prints the last value as text, with the unit formatted, and a data table behind a disclosure", () => {
    const { container } = render(<DisplayBlock part={chart} />);
    expect(container.querySelector("[data-slot=chart-last]")?.textContent).toContain("12.0 GiB");
    expect(container.querySelector("[data-slot=chart-last]")?.textContent).toContain("Quota");
    const details = container.querySelector("details[data-slot=chart-data]");
    expect(details).toBeTruthy();
    expect(details?.hasAttribute("open")).toBe(false);
    expect(within(details as HTMLElement).getByText("Data table")).toBeTruthy();
    expect(details?.querySelector("table")).toBeTruthy();
  });
  it("names each series in a legend row above the plot", () => {
    const { container } = render(<DisplayBlock part={chart} />);
    const legend = container.querySelector("[data-slot=chart-legend]");
    expect(legend).toBeTruthy();
    expect(legend?.querySelectorAll("svg line")).toHaveLength(2);
  });
  it("places points by timestamp: rows carry the epoch, so equal time is equal width", () => {
    const { rows, timeScale } = chartRows([
      { label: "A", points: [{ t: "2026-12-01T00:00:00.000Z", v: 1 }] },
      {
        label: "B",
        points: [
          { t: "2027-01-10T00:00:00.000Z", v: 2 },
          { t: "2026-12-01T00:00:00.000Z", v: 1 },
        ],
      },
    ]);
    expect(timeScale).toBe(true);
    expect(rows.map((r) => r.x)).toEqual([
      Date.parse("2026-12-01T00:00:00.000Z"),
      Date.parse("2027-01-10T00:00:00.000Z"),
    ]);
  });
  it("falls back to a category axis when a label is not a date", () => {
    const { rows, timeScale } = chartRows([
      {
        label: "A",
        points: [
          { t: "mon", v: 1 },
          { t: "tue", v: 2 },
        ],
      },
    ]);
    expect(timeScale).toBe(false);
    expect(rows.map((r) => r.x)).toEqual(["mon", "tue"]);
  });
  it("uses the chart tokens and gives the second series a different dash", () => {
    // happy-dom has no layout, so Recharts draws no SVG here; the styles are what is checked.
    const { container } = render(<DisplayBlock part={chart} />);
    const vars = container.querySelector("[data-slot=chart]")?.getAttribute("style") ?? "";
    expect(vars).toContain("--color-s0: var(--chart-1)");
    expect(vars).toContain("--color-s1: var(--chart-2)");
    expect(CHART_THRESHOLD_STROKE).toBe("var(--chart-threshold)");
    expect(CHART_SERIES[0].dash).toBeUndefined();
    expect(CHART_SERIES[1].dash).toBeTruthy();
    expect(JSON.stringify(CHART_SERIES)).not.toMatch(/ok|danger|warn/);
  });
  it("fits a 400 px frame: the chart scales with its container", () => {
    const { container } = render(<DisplayBlock part={chart} />);
    staysInFrame(container);
    expect(container.querySelector("[data-slot=chart]")?.className).toContain("w-full");
    expect(container.querySelector("[data-slot=chart-block]")?.className).toContain("min-w-0");
  });
  it("falls back to text when the payload does not fit", () => {
    const bad = { ...chart, payload: { series: "no" } } as unknown as DisplayPart;
    const { container } = render(<DisplayBlock part={bad} />);
    expect(container.querySelector("[data-slot=display-fallback]")).toBeTruthy();
  });
});

describe("stat block", () => {
  it("shows each number with its label in the ink colour, never a state hue", () => {
    const { container } = render(<DisplayBlock part={stat} />);
    const items = [...container.querySelectorAll("[data-slot=stat]")];
    expect(items.map((i) => i.textContent)).toEqual([
      "running7",
      "stopped2",
      "paused1",
      "other1,200",
    ]);
    expect(container.querySelector("[data-slot=stat-block]")?.innerHTML).not.toMatch(
      /(ok|danger|warn)/,
    );
    expect(container.querySelector("dd")?.className).toContain("text-fg");
  });
  it("wraps two by two at 400 px: two columns by default, four only in a wide container", () => {
    const { container } = render(<DisplayBlock part={stat} />);
    const cls = container.querySelector("[data-slot=stat-block]")?.className ?? "";
    expect(cls).toContain("grid-cols-2");
    expect(cls).toContain("@lg:grid-cols-4");
    expect(container.querySelector(".\\@container")).toBeTruthy();
    staysInFrame(container);
  });
});

describe("diff block", () => {
  it("shows the field changes in the Diff view with Open full size", () => {
    const { container } = render(<DisplayBlock part={diff(4)} />);
    expect(container.querySelector("[data-slot=diff-view]")).toBeTruthy();
    expect(container.querySelectorAll("[data-kind=removed]")).toHaveLength(2);
    expect(container.querySelectorAll("[data-kind=added]")).toHaveLength(2);
    expect(
      screen
        .getByText(/Open full size/)
        .closest("a")
        ?.getAttribute("href"),
    ).toBe("/vms/9001");
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });
  it("folds past a screen and unfolds on request", async () => {
    const { container } = render(<DisplayBlock part={diff(60)} />);
    expect(container.querySelectorAll("[data-slot=diff-text]")).toHaveLength(DIFF_FOLD_LINES);
    await userEvent.click(screen.getByRole("button", { name: "Show all 60 lines" }));
    expect(container.querySelectorAll("[data-slot=diff-text]")).toHaveLength(60);
  });
  it("fits a 400 px frame: long lines scroll inside the Diff view", () => {
    const { container } = render(<DisplayBlock part={diff(4)} />);
    staysInFrame(container);
    expect(container.querySelector("[data-slot=diff-view] .overflow-x-auto")).toBeTruthy();
    expect(container.querySelector("[data-slot=diff-view]")?.className).toContain("min-w-0");
  });
});

describe("diagram block", () => {
  it("lists the same graph as text, on the server too", () => {
    const html = renderToString(<DisplayBlock part={diagram} />);
    expect(html).toContain("node-example-01 hosts vm-example-01");
    expect(html).toContain("vm-example-02");
    // No browser API on the server: React Flow is not rendered there.
    expect(html).not.toContain("react-flow");
  });
  it("mounts React Flow on the client, read-only, with the state pills in the nodes", async () => {
    const { container } = render(<DisplayBlock part={diagram} />);
    expect(container.querySelector("[data-slot=diagram-canvas]")).toBeTruthy();
    expect(container.querySelector(".react-flow")).toBeTruthy();
    expect(container.querySelector(".react-flow__node")?.className).not.toContain("draggable");
    expect(
      container.querySelectorAll("[data-slot=diagram-text] [data-slot=status-badge]"),
    ).toHaveLength(2);
  });
  it("lays out left to right when wide and top to bottom under 520 px", () => {
    expect(directionFor(null, "LR")).toBe("LR");
    expect(directionFor(DIAGRAM_NARROW_PX, "LR")).toBe("LR");
    expect(directionFor(400, "LR")).toBe("TB");
    const { container } = render(<DiagramBlock payload={diagramPayload} width={400} />);
    expect(
      container.querySelector("[data-slot=diagram-block]")?.getAttribute("data-direction"),
    ).toBe("TB");
    const lr = layoutDiagram(diagramPayload, "LR");
    const tb = layoutDiagram(diagramPayload, "TB");
    expect(lr.positions.get("v1")?.x).toBeGreaterThan(lr.positions.get("n1")?.x ?? 0);
    expect(tb.positions.get("v1")?.y).toBeGreaterThan(tb.positions.get("n1")?.y ?? 0);
  });
  it("fits a 400 px frame: the canvas scrolls inside the frame", () => {
    const { container } = render(<DisplayBlock part={diagram} />);
    staysInFrame(container);
    const canvas = container.querySelector("[data-slot=diagram-canvas]");
    expect(canvas?.className).toContain("overflow-auto");
    expect(canvas?.className).toContain("max-w-full");
  });
});

describe("chart block, counts variant", () => {
  const countPayload = (v: number) => ({
    series: [{ label: "Lines", points: [{ t: "2026-12-12T00:00:00.000Z", v }] }],
    threshold: null,
    unit: "lines",
    lastValueText: `${v} lines`,
    table: { columns: [{ key: "t", label: "Time", type: "time" as const }], rows: [] },
  });

  it("reads naturally and pluralises", () => {
    const one = render(<ChartBlock payload={countPayload(1)} variant="counts" />);
    expect(one.container.querySelector("[data-slot=chart-last]")?.textContent).toBe(
      "1 line in the latest bucket",
    );
    one.unmount();
    const many = render(<ChartBlock payload={countPayload(7)} variant="counts" />);
    expect(many.container.querySelector("[data-slot=chart-last]")?.textContent).toBe(
      "7 lines in the latest bucket",
    );
  });

  it("leaves the default caption unchanged", () => {
    const { container } = render(<ChartBlock payload={countPayload(1)} />);
    expect(container.querySelector("[data-slot=chart-last]")?.textContent).toContain("Latest");
  });

  it("labels x ticks by span: HH:mm up to two days, MM-DD beyond", () => {
    const DAY = 86_400_000;
    expect(fmtSpanTick("2026-12-11T03:10:00.000Z", 2 * DAY)).toBe("03:10");
    expect(fmtSpanTick("2026-12-11T03:10:00.000Z", 2 * DAY + 1)).toBe("12-11");
  });
});
