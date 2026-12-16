// Round 2: option A with tabs. The operator read round 1's stacked drawers as more steps, not as
// sections with different purposes. So the sections become a tab bar, and only steps open in place.
import * as K from "../../round-1/src/content.mjs";
import * as R from "../../round-1/src/options.mjs";

const HIST = `<ul class="hist"><li><span class="mono muted">3 Dec</span><span>finished, 4 of 4 steps, 9.1 GB reclaimed</span></li><li><span class="mono muted">19 Nov</span><span>finished, step 3 skipped: volumes held the space</span></li><li><span class="mono muted">2 Nov</span><span>finished, 4 of 4 steps</span></li></ul>`;

function plan([s, title]) {
  const secs = [
    ["steps", `Steps <span class="n mono">5</span>`, K.planSteps(s)],
    ...K.planSections(s).map(([k, t, , b]) => [k, t, b]),
  ];
  return R.planView(
    s,
    title,
    `<div class="col-a">${R.planCrumbs}${R.planHead(s)}${R.sentence(s)}${s === "approved" ? K.approvedBand : ""}${s === "running" ? K.planProgress() : ""}${K.planFacts(s)}${K.planActions(s)}<div class="tabbed">${R.tabs(`p-${s}`, secs, "steps", "Plan detail")}${R.panels(`p-${s}`, secs, "steps")}</div></div>`,
  );
}
function runbook([screen, title]) {
  const before = screen === "runbook";
  const secs = [
    [
      "steps",
      `Steps <span class="n mono">4</span>`,
      R.rbSteps(screen, { openOutput: R.justRan(screen) }),
    ],
    ["about", "About this runbook", `<p class="brief-s">${K.RB.intro}</p>`],
    ["runs", `Earlier runs <span class="n mono">3</span>`, HIST],
  ];
  return R.rbView(
    screen,
    title,
    `<div class="col-a">${R.rbCrumbs}${R.rbHead(screen)}${R.rbRunBar(screen)}${before ? `<p class="brief-s">${K.RB.intro}</p>${K.rbStart()}` : ""}<div class="tabbed">${R.tabs(`r-${screen}`, secs, "steps", "Runbook detail")}${R.panels(`r-${screen}`, secs, "steps")}</div></div>`,
  );
}
export const option = () => ({
  key: "a2",
  title: "A, with tabs",
  home: "review",
  profiles: R.PROFILES,
  views: [...R.SCREENS.slice(0, 4).map(plan), ...R.SCREENS.slice(4).map(runbook)],
});
