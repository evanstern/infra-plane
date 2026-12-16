// Spec 158: the report sentence, the Needs you / All tab from `?tab=`, and the words joiner.
import { describe, expect, it } from "vitest";
import {
  joinWhatIsWrong,
  latestRead,
  nextTabSearch,
  reportSentence,
  reportTab,
} from "../app/lib/report-shape";

const backed = "backed up with a restore proved";

describe("reportSentence", () => {
  it("counts what is in order and what needs the operator", () => {
    expect(reportSentence({ inOrder: 6, total: 9, needs: 3, noun: "subject", state: backed })).toBe(
      "6 of 9 subjects are backed up with a restore proved. 3 need you.",
    );
  });
  it("says one in the singular", () => {
    expect(reportSentence({ inOrder: 0, total: 1, needs: 1, noun: "subject", state: backed })).toBe(
      "0 of 1 subject is backed up with a restore proved. 1 needs you.",
    );
  });
  it("says nothing needs you at zero", () => {
    expect(reportSentence({ inOrder: 4, total: 4, needs: 0, noun: "subject", state: backed })).toBe(
      "4 of 4 subjects are backed up with a restore proved. Nothing needs you.",
    );
  });
  it("says there is nothing yet when there are no subjects", () => {
    expect(reportSentence({ inOrder: 0, total: 0, needs: 0, noun: "subject", state: backed })).toBe(
      "No subjects yet.",
    );
  });
});

describe("reportTab", () => {
  it("opens on Needs you when something needs the operator", () => {
    expect(reportTab(new URLSearchParams(), 2)).toBe("needs");
  });
  it("opens on All when nothing needs the operator", () => {
    expect(reportTab(new URLSearchParams(), 0)).toBe("all");
  });
  it("follows an explicit ?tab=", () => {
    expect(reportTab(new URLSearchParams("tab=all"), 2)).toBe("all");
    expect(reportTab(new URLSearchParams("tab=needs"), 0)).toBe("needs");
  });
  it("ignores an unknown value", () => {
    expect(reportTab(new URLSearchParams("tab=zzz"), 2)).toBe("needs");
  });
});

describe("nextTabSearch", () => {
  it("leaves no param for the default tab and keeps other params", () => {
    expect(nextTabSearch(new URLSearchParams("tab=all&x=1"), "needs", 2).toString()).toBe("x=1");
    expect(nextTabSearch(new URLSearchParams(), "all", 2).toString()).toBe("tab=all");
  });
  it("sets Needs you explicitly when All is the default", () => {
    expect(nextTabSearch(new URLSearchParams(), "needs", 0).toString()).toBe("tab=needs");
    expect(nextTabSearch(new URLSearchParams("tab=needs"), "all", 0).toString()).toBe("");
  });
});

describe("joinWhatIsWrong", () => {
  it("joins into one sentence, most urgent first", () => {
    expect(joinWhatIsWrong(["No backup in 3 days", "Never restored"])).toBe(
      "No backup in 3 days. Never restored.",
    );
  });
  it("does not double a full stop and gives nothing for nothing", () => {
    expect(joinWhatIsWrong(["Not on a schedule."])).toBe("Not on a schedule.");
    expect(joinWhatIsWrong([])).toBe("");
  });
});

describe("reportSentence verbs", () => {
  it("takes the verb of the report", () => {
    const input = { inOrder: 1, total: 1, needs: 0, noun: "store", state: "room" };
    expect(reportSentence({ ...input, verbs: ["has", "have"] })).toBe(
      "1 of 1 store has room. Nothing needs you.",
    );
    expect(reportSentence({ ...input, total: 3, verbs: ["has", "have"] })).toBe(
      "1 of 3 stores have room. Nothing needs you.",
    );
  });
});

describe("latestRead", () => {
  it("picks the newest time and ignores nulls", () => {
    expect(latestRead(["2026-12-09T12:00:00Z", null, "2026-12-09T12:05:00Z"])).toBe(
      "2026-12-09T12:05:00Z",
    );
    expect(latestRead([null, undefined])).toBeNull();
  });
});
