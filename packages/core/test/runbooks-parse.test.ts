// Spec 118 SC1: the parser finds every `infra-plane` block in order, reads params, substitutes
// {{name}}, and reports invalid blocks with a reason without stopping the others.
import { describe, expect, it } from "vitest";
import { parseRunbook, substitute, withDerived } from "../src/app/runbooks/parse.js";

const known = (tool: string): string | null =>
  ["get_vm", "plan_change"].includes(tool) ? null : `unknown tool "${tool}"`;

const DOC = [
  "# Snapshot a VM",
  "",
  "Read the VM first.",
  "",
  "```infra-plane-params",
  "entity:",
  "  description: The VM, as vm:<id>",
  "snapshot:",
  "  description: Snapshot name",
  "  default: before-change",
  "```",
  "",
  '```infra-plane tool=get_vm title="Read the VM"',
  'vmid: "{{vmid}}"',
  "```",
  "",
  "A block in another language is prose:",
  "",
  "````text",
  "```infra-plane tool=get_vm",
  "```",
  "````",
  "",
  "```infra-plane tool=nope",
  "a: 1",
  "```",
  "",
  "```infra-plane tool=plan_change",
  "{ action: snapshot.create, vmid: '{{vmid}}', params: { name: '{{snapshot}}' } }",
  "```",
  "",
  "```infra-plane tool=get_vm",
  "vmid: [unclosed",
  "```",
  "",
  "```infra-plane tool=get_vm",
  "vmid: '{{undeclared}}'",
  "```",
  "",
  "```infra-plane tool=get_vm",
  "vmid: 1",
].join("\n");

describe("parseRunbook", () => {
  const p = parseRunbook(DOC, known);

  it("finds every infra-plane block in document order", () => {
    expect(p.cells.map((c) => [c.index, c.tool, c.reason === null])).toEqual([
      [0, "get_vm", true],
      [1, "nope", false],
      [2, "plan_change", true],
      [3, "get_vm", false],
      [4, "get_vm", false],
      [5, "get_vm", false],
    ]);
    expect(p.cells[0]?.title).toBe("Read the VM");
    expect(p.cells[2]?.input).toEqual({
      action: "snapshot.create",
      vmid: "{{vmid}}",
      params: { name: "{{snapshot}}" },
    });
  });

  it("reports each invalid block with its own reason and keeps the rest", () => {
    expect(p.cells[1]?.reason).toBe('unknown tool "nope"');
    expect(p.cells[3]?.reason).toMatch(/not valid YAML/);
    expect(p.cells[4]?.reason).toMatch(/\{\{undeclared\}\}/);
    expect(p.cells[5]?.reason).toBe("the block is never closed");
  });

  it("reads declared params and does not show the params block as prose", () => {
    expect(p.params).toEqual([
      { name: "entity", description: "The VM, as vm:<id>", default: null },
      { name: "snapshot", description: "Snapshot name", default: "before-change" },
    ]);
    expect(p.paramsError).toBeNull();
    const prose = p.segments.filter((s) => s.kind === "prose").map((s) => s.text);
    expect(prose.join("\n")).not.toContain("infra-plane-params");
    expect(prose.join("\n")).toContain("```infra-plane tool=get_vm"); // inside a text fence
  });

  it("reports a bad params block without dropping the cells", () => {
    const bad = parseRunbook(
      "```infra-plane-params\n- a\n```\n```infra-plane tool=get_vm\n{}\n```",
      known,
    );
    expect(bad.paramsError).toMatch(/map/);
    expect(bad.cells).toHaveLength(1);
  });

  it("substitutes strings only, and a whole-placeholder whole number becomes a number", () => {
    const values = withDerived({ entity: "vm:9004", snapshot: "s1" });
    expect(values.vmid).toBe("9004");
    expect(
      substitute(
        { vmid: "{{vmid}}", params: { name: "snap-{{snapshot}}" }, list: ["{{entity}}"] },
        values,
      ),
    ).toEqual({ vmid: 9004, params: { name: "snap-s1" }, list: ["vm:9004"] });
    expect(() => substitute({ a: "{{missing}}" }, values)).toThrow(/missing/);
  });
});
