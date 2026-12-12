import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  type DisagreementSide,
  orderSides,
  ProvenanceMark,
  SourcesDisagree,
  SourcesDisagreeMark,
} from "../src/components/ds/provenance";
import { STATES } from "../src/lib/states";

const doc = (handle: string, updatedAt: string): DisagreementSide => ({
  handle,
  source: "runbooks: demo-web",
  version: "v3",
  updatedAt,
  kind: "document",
  snippet: `excerpt of ${handle}`,
});
const live = (handle: string): DisagreementSide => ({
  handle,
  source: "demo-live: get_vm",
  version: "live",
  updatedAt: "2026-12-09T10:00:00Z",
  kind: "live",
  snippet: `excerpt of ${handle}`,
});

describe("Provenance family", () => {
  it("is in the state table with three states and Marker has sources-disagree", () => {
    expect(
      STATES.filter((s) => s.family === "Provenance")
        .map((s) => s.state)
        .sort(),
    ).toEqual(["documented", "inferred", "observed"]);
    expect(STATES.some((s) => s.family === "Marker" && s.state === "sources-disagree")).toBe(true);
  });

  it.each([
    ["documented", "pale"],
    ["observed", "mid"],
    ["inferred", "pale"],
  ] as const)("ProvenanceMark %s sits on the %s rung with a text label", (value, rung) => {
    const { container } = render(<ProvenanceMark value={value} />);
    const mark = container.querySelector("[data-slot=provenance-mark]");
    expect(mark?.getAttribute("data-state")).toBe(value);
    expect(mark?.getAttribute("data-rung")).toBe(rung);
    expect(mark?.querySelector("svg")).not.toBeNull();
    expect(screen.getByText(`${value} (provenance)`, { selector: ".sr-only" })).toBeTruthy();
  });
});

describe("orderSides", () => {
  it("lists the live side first and followed, whichever the model named first", () => {
    const [x, y] = orderSides(doc("S1", "2026-12-01T00:00:00Z"), live("S2"), "S2");
    expect([x.handle, x.followed, y.handle, y.followed]).toEqual(["S2", true, "S1", false]);
  });

  it("lists the newer document first and follows neither", () => {
    const [x, y] = orderSides(
      doc("S1", "2026-11-01T00:00:00Z"),
      doc("S2", "2026-12-01T00:00:00Z"),
      null,
    );
    expect([x.handle, x.followed, y.handle, y.followed]).toEqual(["S2", false, "S1", false]);
  });

  it("keeps the model's order for equal times", () => {
    const [x] = orderSides(
      doc("S1", "2026-12-01T00:00:00Z"),
      doc("S2", "2026-12-01T00:00:00Z"),
      null,
    );
    expect(x.handle).toBe("S1");
  });
});

describe("SourcesDisagree", () => {
  it("shows both excerpts with source, version and time, live first labelled followed", () => {
    render(<SourcesDisagree a={doc("S1", "2026-12-01T00:00:00Z")} b={live("S2")} live="S2" />);
    const sides = screen.getAllByRole("region");
    expect(sides).toHaveLength(2);
    expect(within(sides[0] as HTMLElement).getByText("Live state, followed")).toBeTruthy();
    expect(within(sides[0] as HTMLElement).getByText("excerpt of S2")).toBeTruthy();
    expect(within(sides[0] as HTMLElement).getByText("get_vm", { exact: false })).toBeTruthy();
    expect(within(sides[1] as HTMLElement).getByText("v3")).toBeTruthy();
    expect(within(sides[1] as HTMLElement).queryByText("Live state, followed")).toBeNull();
    expect(screen.getAllByText("Last updated")).toHaveLength(2);
  });

  it("labels neither side followed with two documents", () => {
    render(
      <SourcesDisagree
        a={doc("S1", "2026-11-01T00:00:00Z")}
        b={doc("S2", "2026-12-01T00:00:00Z")}
        live={null}
      />,
    );
    expect(screen.queryByText("Live state, followed")).toBeNull();
    const sides = screen.getAllByRole("region");
    expect(within(sides[0] as HTMLElement).getByText("excerpt of S2")).toBeTruthy();
  });

  it("opens from the sources-disagree mark", async () => {
    render(<SourcesDisagreeMark a={doc("S1", "2026-12-01T00:00:00Z")} b={live("S2")} live="S2" />);
    expect(screen.queryByText("excerpt of S1")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /sources disagree/ }));
    await waitFor(() => expect(screen.getByText("excerpt of S1")).toBeTruthy());
    expect(screen.getByText("Live state, followed")).toBeTruthy();
  });
});
