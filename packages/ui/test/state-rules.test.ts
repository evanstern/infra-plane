import { describe, expect, it } from "vitest";
import {
  checkStateRules,
  type RuleSpec,
  type RuleState,
} from "../../../scripts/lib/state-rules.mjs";
import { STATES } from "../src/lib/states";
import pairs from "../src/styles/contrast-pairs.json";

const spec: RuleSpec = pairs;

const mk = (family: string, state: string, icon: string, hue: string, rung: string): RuleState => ({
  family,
  state,
  label: state,
  icon,
  hue,
  rung,
});

// A family that satisfies rules 1 to 3 on its own, so a fixture isolates the rule under test.
const sound = (family: string, solid: RuleState): RuleState[] => [
  solid,
  mk(family, "calm", `${family}-calm`, "neutral", "pale"),
];

const viewSpec: RuleSpec = {
  reservedHues: spec.reservedHues,
  viewSets: [{ name: "Together", families: ["Alpha", "Beta", "Absent"] }],
};

describe("state-table rules", () => {
  it("passes on the built table and the real spec", () => {
    expect(checkStateRules(STATES as readonly RuleState[], spec)).toEqual([]);
  });

  it("declares the Inbox and Coverage matrix view sets", () => {
    expect(spec.viewSets?.map((v) => v.name)).toEqual(["Inbox", "Coverage matrix"]);
  });

  describe("rule 4: reserved hues", () => {
    const check = (state: string, hue: string) =>
      checkStateRules(sound("Alpha", mk("Alpha", state, "Ban", hue, "solid")), viewSpec).filter(
        (m) => m.includes("rule 4"),
      );

    it.each(["expired", "down"])("allows %s on the danger hue", (state) => {
      expect(check(state, "danger")).toEqual([]);
    });

    it("rejects any other new name on the danger hue and names the state", () => {
      expect(check("exploded", "danger")).toEqual([
        "state table rule 4: Alpha:exploded uses the reserved danger hue",
      ]);
    });

    it("rejects a non-destructive state on the warn hue", () => {
      expect(check("sleepy", "warn")).toEqual([
        "state table rule 4: Alpha:sleepy uses the reserved warn hue",
      ]);
    });
  });

  describe("rule 5: solid icons shown together", () => {
    const pair = (hueB: string, iconB = "Ban") => [
      ...sound("Alpha", mk("Alpha", "one", "Ban", "action", "solid")),
      ...sound("Beta", mk("Beta", "two", iconB, hueB, "solid")),
    ];

    it("fails on the same icon and different hues, naming view, icon and both states", () => {
      expect(checkStateRules(pair("violet"), viewSpec)).toEqual([
        "state table rule 5: view Together: Alpha:one (action) and Beta:two (violet) share the solid rung and the icon Ban",
      ]);
    });

    it("passes on the same icon and the same hue", () => {
      expect(checkStateRules(pair("action"), viewSpec)).toEqual([]);
    });

    it("passes on different icons", () => {
      expect(checkStateRules(pair("violet", "Clock"), viewSpec)).toEqual([]);
    });

    it("ignores states that are not on the solid rung", () => {
      const states = [
        ...sound("Alpha", mk("Alpha", "one", "Ban", "action", "solid")),
        mk("Beta", "two", "Ban", "violet", "pale"),
        mk("Beta", "calm", "Beta-calm", "neutral", "mid"),
      ];
      expect(checkStateRules(states, viewSpec)).toEqual([]);
    });

    it("ignores families outside the view set", () => {
      const states = [
        ...sound("Alpha", mk("Alpha", "one", "Ban", "action", "solid")),
        ...sound("Gamma", mk("Gamma", "two", "Ban", "violet", "solid")),
      ];
      expect(checkStateRules(states, viewSpec)).toEqual([]);
    });

    it("skips a family named in a view set but absent from the table", () => {
      const states = sound("Alpha", mk("Alpha", "one", "Ban", "action", "solid"));
      expect(checkStateRules(states, viewSpec)).toEqual([]);
    });
  });
});
