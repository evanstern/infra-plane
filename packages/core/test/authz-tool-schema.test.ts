import { describe, expect, it } from "vitest";
import { z } from "zod";
import { cedarTypeOfInput, cedarTypeText, projectInput } from "../src/index.js";

const typeText = (schema: z.ZodType) => {
  const t = cedarTypeOfInput(schema);
  return { text: t.type ? cedarTypeText(t.type) : null, omitted: t.omitted };
};

describe("zod to Cedar type mapper", () => {
  it("maps strings, enums, integers, booleans, arrays and nested objects", () => {
    const r = typeText(
      z.object({
        name: z.string(),
        mode: z.enum(["a", "b"]),
        vmid: z.number().int(),
        force: z.boolean().optional(),
        tags: z.array(z.string()),
        disk: z.object({ size: z.int(), label: z.string().optional() }),
      }),
    );
    expect(r.text).toBe(
      '{ "name": String, "mode": String, "vmid": Long, "force"?: Bool, "tags": Set<String>, "disk": { "size": Long, "label"?: String } }',
    );
    expect(r.omitted).toEqual([]);
  });

  it("omits what it cannot type and lists the paths", () => {
    const r = typeText(
      z.object({
        ratio: z.number(),
        either: z.union([z.string(), z.number().int()]),
        same: z.union([z.string(), z.enum(["x"])]),
        bag: z.record(z.string(), z.string()),
        fixed: z.literal("x"),
        items: z.array(z.number()),
        keep: z.string(),
      }),
    );
    expect(r.text).toBe('{ "same": String, "keep": String }');
    expect(r.omitted).toEqual([
      "input.ratio",
      "input.either",
      "input.bag",
      "input.fixed",
      "input.items[]",
    ]);
  });

  it("stops nesting records at depth 4", () => {
    const deep = z.object({ a: z.object({ b: z.object({ c: z.object({ d: z.object({}) }) }) }) });
    const r = typeText(deep);
    expect(r.text).toBe('{ "a": { "b": { "c": {} } } }');
    expect(r.omitted).toEqual(["input.a.b.c.d"]);
  });

  it("types nothing for a non-object input", () => {
    expect(typeText(z.string())).toEqual({ text: null, omitted: ["input"] });
  });

  it("projects the validated input to exactly the typed attributes", () => {
    const schema = z.object({
      name: z.string(),
      n: z.number().int().optional(),
      ratio: z.number(),
      tags: z.array(z.string()),
    });
    const t = cedarTypeOfInput(schema).type;
    if (!t) throw new Error("no type");
    const input = schema.parse({ name: "vm", ratio: 1.5, tags: ["a"] });
    expect(projectInput(t, input)).toEqual({ name: "vm", tags: ["a"] });
    expect(projectInput(t, { ...input, n: 3 })).toEqual({ name: "vm", n: 3, tags: ["a"] });
    expect(projectInput(t, { name: 5, tags: [] })).toBeUndefined();
  });
});
