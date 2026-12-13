import { describe, expect, it } from "vitest";
import { displaySourceName } from "../app/lib/personal-sources";

describe("displaySourceName (spec 096)", () => {
  it("labels the bundled guides App docs", () => {
    expect(displaySourceName("app-docs")).toBe("App docs");
  });

  it("leaves every other source as named", () => {
    expect(displaySourceName("akashic")).toBe("akashic");
    expect(displaySourceName("hypervisor")).toBe("hypervisor");
  });
});
