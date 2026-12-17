// The inputs whose canonical form is pinned (spec 171 D4). The same list is compared against the
// core's `canonicalJson` in apps/server/test/gateway-canonical.test.ts.
export const CANONICAL_INPUTS: readonly unknown[] = [
  null,
  true,
  0,
  -1.5,
  'text "quoted" \u00e9',
  undefined,
  [],
  {},
  [1, undefined, "a", null],
  { b: 1, a: 2, c: { z: [3, { y: 1, x: 2 }], a: null } },
  { skip: undefined, fn: () => 1, keep: "yes" },
  new Date("2026-12-12T12:00:00.000Z"),
  { at: new Date("2026-01-01T00:00:00.000Z"), nested: [new Date("2026-02-02T00:00:00.000Z")] },
  { "key with space": 1, "\u00e9": 2, "": 3 },
  { arguments: { name: "a", count: 3, flags: [true, false] } },
];
