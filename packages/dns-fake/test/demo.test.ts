import { describe, expect, it } from "vitest";
import { createDemoDns, DEMO_RECORDS } from "../src/index.js";

describe("demo DNS", () => {
  it("holds one missing declared record and one unmanaged record", async () => {
    const live = await createDemoDns().listLive(new Date(Date.now() + 5000));
    const names = live.map((r) => r.name);
    expect(DEMO_RECORDS.filter((r) => !names.includes(r.name)).map((r) => r.name)).toEqual([
      "wiki.example.internal",
    ]);
    expect(names).toContain("printer.example.internal");
  });
});
