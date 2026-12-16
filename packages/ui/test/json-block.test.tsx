import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { JsonBlock } from "../src/components/ds/json-block";
import { formatJson } from "../src/lib/format-json";

describe("formatJson", () => {
  it("indents by two spaces with every brace on its own line", () => {
    expect(formatJson({ a: 1, b: { c: [1, 2] } })).toBe(
      '{\n  "a": 1,\n  "b": {\n    "c": [\n      1,\n      2\n    ]\n  }\n}',
    );
  });

  it("is empty for a value JSON cannot hold", () => {
    expect(formatJson(undefined)).toBe("");
  });
});

describe("JsonBlock", () => {
  it("renders the formatted text in a pre block", () => {
    render(<JsonBlock value={{ kind: "drill.start" }} label="Step parameters" />);
    const block = screen
      .getByRole("region", { name: "Step parameters" })
      .querySelector("pre") as HTMLElement;
    expect(block.tagName).toBe("PRE");
    expect(block.textContent).toBe('{\n  "kind": "drill.start"\n}');
  });
});
