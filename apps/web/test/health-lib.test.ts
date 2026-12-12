// Spec 045 T015/T016: the pure helpers behind the Health report and the Health tab.
import { describe, expect, it } from "vitest";
import {
  checkPill,
  entityHref,
  entityLabel,
  filterChecks,
  groupChecks,
  hasHealthContent,
  healthCheckHref,
  hostNumbers,
} from "../app/lib/health";
import {
  check,
  DOWN,
  EMPTY_REPORT,
  entityView,
  FLAPPING,
  ORPHAN,
  SILENT,
  sample,
  UP_VM,
} from "./health-fixtures";

describe("checkPill", () => {
  it("wears the Check family for every state", () => {
    for (const state of ["up", "down", "flapping", "silent"] as const) {
      expect(checkPill(state)).toEqual({ family: "Check", state });
    }
  });
});

describe("entityLabel and entityHref", () => {
  it("names each entity kind in words and links the ones that have a page", () => {
    expect(entityLabel("vm:9001")).toBe("VM 9001");
    expect(entityLabel("node:node-example-01")).toBe("Node node-example-01");
    expect(entityLabel("stack:docker-example-01/shop")).toBe("Stack shop on docker-example-01");
    expect(entityLabel("host:docker-example-02")).toBe("Host docker-example-02");
    expect(entityLabel("workload:docker-example-01/c1")).toBe("Workload c1 on docker-example-01");
    expect(entityLabel(null)).toBe("Cannot be placed");

    expect(entityHref("vm:9001")).toBe("/estate/vms/9001");
    expect(entityHref("node:node-example-01")).toBe("/estate/nodes/node-example-01");
    expect(entityHref("stack:docker-example-01/shop")).toBe(
      "/estate/stacks/docker-example-01%2Fshop",
    );
    expect(entityHref("host:docker-example-02")).toBeNull();
    expect(entityHref(null)).toBeNull();
  });

  it("links a check to its place in the report", () => {
    expect(healthCheckHref("demo-checks:cache")).toBe("/estate/reports/health#demo-checks%3Acache");
  });
});

describe("groupChecks", () => {
  it("groups by entity in the order the server sent, placeable entities before the unplaced", () => {
    const a = check({ id: "s:a", entity: "vm:1", state: "down" });
    const b = check({ id: "s:b", entity: "vm:2", state: "flapping" });
    const c = check({ id: "s:c", entity: "vm:1", state: "up" });
    const groups = groupChecks([a, b, c, ORPHAN]);
    expect(groups.map((g) => g.entity)).toEqual(["vm:1", "vm:2", null]);
    expect(groups[0]?.checks.map((x) => x.id)).toEqual(["s:a", "s:c"]);
    expect(groups[0]?.worst).toBe("down");
  });
});

describe("filterChecks", () => {
  const all = [DOWN, FLAPPING, SILENT, UP_VM];
  it("keeps everything with no filter", () => {
    expect(filterChecks(all, {})).toHaveLength(4);
  });
  it("filters by state and by source", () => {
    expect(filterChecks(all, { state: "down" }).map((c) => c.id)).toEqual([DOWN.id]);
    const other = check({ id: "other:x", source: "other" });
    expect(filterChecks([...all, other], { source: "other" }).map((c) => c.id)).toEqual([
      "other:x",
    ]);
  });
});

describe("hostNumbers", () => {
  it("returns CPU, memory and disk as whole percents, with a dash for a missing value", () => {
    expect(hostNumbers(sample())).toEqual([
      { label: "CPU", value: "5%" },
      { label: "Memory", value: "33%" },
      { label: "Disk", value: "91%" },
    ]);
    expect(hostNumbers(sample({ cpuPct: null }))[0]).toEqual({ label: "CPU", value: "-" });
  });
});

describe("hasHealthContent", () => {
  it("is true when the entity has a check, a metric or a finding", () => {
    expect(hasHealthContent(entityView())).toBe(true);
    expect(
      hasHealthContent({ ...EMPTY_REPORT, worst: null, findings: entityView().findings }),
    ).toBe(true);
    expect(hasHealthContent({ ...EMPTY_REPORT, worst: null })).toBe(false);
    expect(hasHealthContent(null)).toBe(false);
  });
});
