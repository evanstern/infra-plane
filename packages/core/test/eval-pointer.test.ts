// Spec 170 T002: JSON Pointer reads and the five assertion ops.
import type { EvalAssertion, EvalJson } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  checkAssertion,
  checkAssertions,
  jsonEqual,
  readPointer,
} from "../src/app/evals/pointer.js";

const doc: EvalJson = {
  plans: [{ kind: "vm.reboot", status: "pending", steps: ["vm.reboot"] }],
  "a/b": { "c~d": 1 },
  empty: null,
  list: [],
  name: "demo-web",
  fakes: { hypervisor: { vms: [{ name: "demo-web", status: "running" }] } },
};

const a = (at: string, op: EvalAssertion["op"], value?: EvalJson): EvalAssertion => ({
  at,
  op,
  ...(value === undefined ? {} : { value }),
});

describe("readPointer", () => {
  it("reads the whole document with the empty pointer", () => {
    expect(readPointer(doc, "")).toEqual({ found: true, value: doc });
  });
  it("walks objects and arrays", () => {
    expect(readPointer(doc, "/plans/0/status")).toEqual({ found: true, value: "pending" });
    expect(readPointer(doc, "/fakes/hypervisor/vms/0/name")).toEqual({
      found: true,
      value: "demo-web",
    });
  });
  it("unescapes ~1 and ~0", () => {
    expect(readPointer(doc, "/a~1b/c~0d")).toEqual({ found: true, value: 1 });
  });
  it("finds null, and finds nothing past the end, at a bad index or through a scalar", () => {
    expect(readPointer(doc, "/empty")).toEqual({ found: true, value: null });
    expect(readPointer(doc, "/plans/1")).toEqual({ found: false });
    expect(readPointer(doc, "/plans/01")).toEqual({ found: false });
    expect(readPointer(doc, "/plans/-")).toEqual({ found: false });
    expect(readPointer(doc, "/name/length")).toEqual({ found: false });
    expect(readPointer(doc, "/nope")).toEqual({ found: false });
    expect(readPointer(doc, "plans")).toEqual({ found: false });
  });
});

describe("jsonEqual", () => {
  it("ignores key order and compares deeply", () => {
    expect(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
    expect(jsonEqual(null, 0)).toBe(false);
  });
});

describe("assertion ops", () => {
  it("equals", () => {
    expect(checkAssertion(doc, a("/plans/0/status", "equals", "pending")).passed).toBe(true);
    expect(checkAssertion(doc, a("/plans/0/status", "equals", "applied")).passed).toBe(false);
    expect(checkAssertion(doc, a("/plans/0", "equals", { kind: "x" })).passed).toBe(false);
    expect(checkAssertion(doc, a("/nope", "equals", 1)).passed).toBe(false);
  });
  it("exists and absent", () => {
    expect(checkAssertion(doc, a("/empty", "exists")).passed).toBe(true);
    expect(checkAssertion(doc, a("/nope", "exists")).passed).toBe(false);
    expect(checkAssertion(doc, a("/nope", "absent")).passed).toBe(true);
    expect(checkAssertion(doc, a("/empty", "absent")).passed).toBe(false);
  });
  it("contains: array element, substring, object key", () => {
    expect(checkAssertion(doc, a("/plans/0/steps", "contains", "vm.reboot")).passed).toBe(true);
    expect(checkAssertion(doc, a("/plans/0/steps", "contains", "vm.start")).passed).toBe(false);
    expect(checkAssertion(doc, a("/name", "contains", "web")).passed).toBe(true);
    expect(checkAssertion(doc, a("/a~1b", "contains", "c~d")).passed).toBe(true);
    expect(
      checkAssertion(
        doc,
        a("/plans", "contains", { kind: "vm.reboot", status: "pending", steps: ["vm.reboot"] }),
      ).passed,
    ).toBe(true);
    expect(checkAssertion(doc, a("/nope", "contains", "x")).passed).toBe(false);
  });
  it("count: array length, string length, key count", () => {
    expect(checkAssertion(doc, a("/plans", "count", 1)).passed).toBe(true);
    expect(checkAssertion(doc, a("/list", "count", 0)).passed).toBe(true);
    expect(checkAssertion(doc, a("/plans", "count", 2)).passed).toBe(false);
    expect(checkAssertion(doc, a("/name", "count", 8)).passed).toBe(true);
    expect(checkAssertion(doc, a("/fakes", "count", 1)).passed).toBe(true);
    expect(checkAssertion(doc, a("/empty", "count", 0)).passed).toBe(false);
  });
  it("returns the value found, for the transcript", () => {
    expect(checkAssertion(doc, a("/plans/0/status", "equals", "applied")).actual).toBe("pending");
    expect(checkAssertion(doc, a("/nope", "exists")).actual).toBeUndefined();
  });
  it("checkAssertions keeps the order", () => {
    const r = checkAssertions(doc, [a("/name", "exists"), a("/nope", "exists")]);
    expect(r.map((x) => x.passed)).toEqual([true, false]);
  });
});
