import { describe, expect, it } from "vitest";
import { LEVEL3_REASON_TEXT, reasonText } from "../app/lib/qa-reason-text";

describe("reasonText", () => {
  it("maps each reason to its display text", () => {
    expect(LEVEL3_REASON_TEXT).toEqual({
      parse: "the checker's reply could not be read",
      "call-failed": "the checker could not be reached",
      deadline: "the check did not finish in time",
      "missing-chunk": "the source excerpt was not kept",
      stopped: "the answer stopped before it was checked",
      interrupted: "the check was interrupted",
    });
  });

  it("returns undefined for a null reason", () => {
    expect(reasonText(null)).toBeUndefined();
  });
});
