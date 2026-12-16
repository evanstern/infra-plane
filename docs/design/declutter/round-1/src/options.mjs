// The three options. Each arranges the same pieces (content.mjs) inside the confirmed frame.
//   A  Drawers: one column, closed drawers that open in place.
//   B  Focus:   one stage at a time, one card, the full plan behind one control.
//   C  Rail:    the decision in a rail that stays put, the detail in tabs beside it.
import { view } from "../../../context-engines/round-1/src/frame.mjs";
import { crumbs } from "../../../context-engines/round-1/src/kit.mjs";
import * as K from "./content.mjs";

const { icon, mark, drawer, to, inert, esc } = K;
const PLAN_SCREENS = [
  ["review", "Plan: waiting for approval"],
  ["approved", "Plan: approved, not run yet"],
  ["running", "Plan: running"],
  ["done", "Plan: finished"],
];
const RB_SCREENS = [
  ["runbook", "Runbook: before a run"],
  ["rb-change", "Runbook: stopped at a command"],
  ["rb-output", "Runbook: output shown, next command"],
  ["rb-done", "Runbook: finished"],
];
export const planView = (id, title, body) =>
  view(id, { here: "plan", tree: false, nav: "plans", title }, body);
export const rbView = (id, title, body) =>
  view(id, { here: "runbook", tree: false, nav: "agents", title }, body);

export const planCrumbs = crumbs([to("review", "Plans"), K.PLAN.title]);
export const rbCrumbs = crumbs([
  to("runbook", "Automation"),
  to("runbook", "Runbooks"),
  K.RB.title,
]);
export const planHead = (s) =>
  `<header class="brief-head"><h1>${K.PLAN.title}</h1>${K.planMark[s]}</header><p class="brief-meta muted">${K.planMeta[s]}</p>`;
export const rbHead = (screen) =>
  `<header class="brief-head"><h1>${K.RB.title}</h1>${K.rbStatus(screen).mark}</header><p class="brief-meta muted">${K.RB.sub}</p>`;
export const sentence = (s) =>
  s === "done" || s === "running"
    ? ""
    : `<p class="brief-s">${K.PLAN.sentence} ${K.PLAN.untouched}</p>`;
const stepsMeta = (s) =>
  s === "done" ? "5 of 5 done" : s === "running" ? `${K.LIVE} of 5 done` : "5 steps, about 12 min";
const sectionDrawers = (s) =>
  K.planSections(s)
    .map(([, t, m, b]) => drawer(t, m, b))
    .join("");

// ---- Tabs (option C). The mock-up's script shows the panel of the pressed tab. ------------------------
export const tabs = (group, items, sel, label, cls = "") =>
  `<div class="tabs ${cls}" role="tablist" aria-label="${label}">${items.map(([k, l]) => `<button type="button" role="tab" data-tab="${group}:${k}" aria-selected="${k === sel}">${l}</button>`).join("")}</div>`;
export const panels = (group, items, sel) =>
  items
    .map(
      ([k, , body]) =>
        `<div role="tabpanel" data-panel="${group}:${k}"${k === sel ? "" : " hidden"}>${body}</div>`,
    )
    .join("");

// ---- Runbook step, as one line that opens (options A and B) -------------------------------------------
function rbStepRow(screen, i, opts = {}) {
  const s = K.RB_STEPS[i];
  const st = K.rbStepState(screen, i);
  const right = st === "done" ? `<span class="stp-time">${s.result}</span>` : K.effectTag(s);
  const body =
    st === "needs"
      ? `<p class="muted">${s.note}</p>${K.rbApproval(screen, i)}`
      : st === "done"
        ? `<p class="muted">${s.note}</p>${s.cmd ? K.pre(s.cmd, "cmdtext") : ""}${K.rbOutput(i, opts.openOutput === i)}`
        : `<p class="muted">${s.note}</p>${s.cmd ? K.pre(s.cmd, "cmdtext") : ""}`;
  const open = st === "needs" || opts.openOutput === i;
  return `<li><details class="stp" data-state="${st}"${open ? " open" : ""}><summary><span class="stp-n mono">${i + 1}</span>${mark(`step:${st}`, { compact: true })}<span class="stp-t">${s.text}</span>${right}${icon("chevron", "dz-caret")}</summary><div class="stp-b">${body}</div></details></li>`;
}
export const rbSteps = (screen, opts) =>
  `<ol class="stps">${K.RB_STEPS.map((_, i) => rbStepRow(screen, i, opts)).join("")}</ol>`;
export const rbRunBar = (screen) => {
  const st = K.rbStatus(screen);
  const at = K.RB_AT[screen];
  if (at.run === "none") return "";
  if (at.run === "finished") return K.rbDoneBand;
  return K.band(
    "wait",
    `${icon("Hand")}<div><p class="strong">${st.text}</p><p class="muted">${st.sub}</p></div>`,
  );
};
// The output of the step just run stays open on the "output" screen, so the result is in view.
export const justRan = (screen) => (screen === "rb-output" ? 1 : undefined);

// ======================================================================================================
// A. Drawers
// ======================================================================================================
function aPlan([s, title]) {
  return planView(
    s,
    title,
    `<div class="col-a">${planCrumbs}${planHead(s)}${sentence(s)}${s === "approved" ? K.approvedBand : ""}${s === "running" ? K.planProgress() : ""}${K.planFacts(s)}${K.planActions(s)}<div class="dzs">${drawer("Steps", stepsMeta(s), K.planSteps(s), { open: s === "running" })}${sectionDrawers(s)}</div></div>`,
  );
}
function aRunbook([screen, title]) {
  const before = screen === "runbook";
  return rbView(
    screen,
    title,
    `<div class="col-a">${rbCrumbs}${rbHead(screen)}${rbRunBar(screen)}${before ? `<p class="brief-s">${K.RB.intro}</p>${K.rbStart()}` : ""}<h2 class="sec-h">Steps</h2>${rbSteps(screen, { openOutput: justRan(screen) })}<div class="dzs">${before ? "" : drawer("About this runbook", "when to use it", `<p>${K.RB.intro}</p>`)}${drawer("Earlier runs", "3, the last on 3 Dec", `<ul class="hist"><li><span class="mono muted">3 Dec</span><span>finished, 4 of 4 steps, 9.1 GB reclaimed</span></li><li><span class="mono muted">19 Nov</span><span>finished, step 3 skipped: volumes held the space</span></li><li><span class="mono muted">2 Nov</span><span>finished, 4 of 4 steps</span></li></ul>`)}</div></div>`,
  );
}

// ======================================================================================================
// B. Focus
// ======================================================================================================
const stages = (items, at, label) =>
  `<ol class="stages" aria-label="${label}">${items.map((l, i) => `<li data-at="${i < at ? "past" : i === at ? "now" : "next"}"${i === at ? ' aria-current="step"' : ""}><span class="stage-n">${i < at ? icon("check") : i + 1}</span><span class="stage-l">${l}</span></li>`).join("")}</ol>`;
const PLAN_STAGE = { review: 0, approved: 1, running: 2, done: 3 };
function bPlan([s, title]) {
  const card =
    s === "review"
      ? `<p class="focus-q">Run this restore drill?</p>${sentence(s)}${K.planFacts(s)}${K.planActions(s)}`
      : s === "approved"
        ? `${K.approvedBand}${K.planFacts(s)}${K.planActions(s)}`
        : s === "running"
          ? `${K.planProgress()}${K.stepDots(s)}${K.liveTail()}<p class="muted">Then: record the restore proof, and remove temporary VM 9901.</p>`
          : `<p class="focus-q">The backup restores and boots.</p>${K.planFacts(s)}${K.planActions(s)}`;
  return planView(
    s,
    title,
    `<div class="col-b">${planCrumbs}${planHead(s)}${stages(["Review", "Approve", "Run", "Result"], PLAN_STAGE[s], "Stages of this plan")}<section class="focus">${card}</section>${drawer("Show the full plan", "steps, checks, the raw change, what it touches, history", `<div class="dzs">${drawer("Steps", stepsMeta(s), K.planSteps(s, { open: false }))}${sectionDrawers(s)}</div>`, { cls: "whole" })}</div>`,
  );
}
function bRunbook([screen, title]) {
  const at = K.RB_AT[screen];
  const names = K.RB_STEPS.map((s) => s.short);
  const stageAt = at.run === "finished" ? 4 : at.run === "none" ? -1 : at.wait;
  const receipts = K.RB_STEPS.slice(0, at.done)
    .map(
      (s, i) =>
        `<li>${mark("step:done", { compact: true })}<span class="rc-t"><span class="muted">${i + 1}. ${s.text}:</span> ${s.result}</span>${s.out ? `<details class="more"><summary>output</summary><span class="more-b">${K.pre(s.out)}</span></details>` : ""}</li>`,
    )
    .join("");
  const next = at.wait !== null && K.RB_STEPS[at.wait + 1];
  const card =
    at.run === "none"
      ? `<p class="focus-q">Run this on ${K.mono(K.RB.target)}?</p><p class="brief-s">${K.RB.intro}</p>${K.rbStart()}`
      : at.run === "finished"
        ? K.rbDoneBand
        : `<p class="focus-step muted">Step ${at.wait + 1} of 4 · ${K.RB_STEPS[at.wait].text}</p><p class="muted">${K.RB_STEPS[at.wait].note}</p>${K.rbApproval(screen, at.wait)}`;
  return rbView(
    screen,
    title,
    `<div class="col-b">${rbCrumbs}${rbHead(screen)}${stages(names, stageAt, "Steps of this run")}${receipts ? `<ul class="receipts" aria-label="Steps already run">${receipts}</ul>` : ""}<section class="focus">${card}</section>${next ? `<p class="next muted">Next: step ${at.wait + 2}, ${next.text.toLowerCase()} ${next.kind === "command" ? "(needs your approval)" : "(runs on its own)"}.</p>` : ""}${drawer("Show the whole runbook", "its text and all 4 steps", `<p>${K.RB.intro}</p>${rbSteps(screen, {})}`, { cls: "whole" })}</div>`,
  );
}

// ======================================================================================================
// C. Rail
// ======================================================================================================
function cPlan([s, title]) {
  const secs = [
    ["steps", `Steps <span class="n mono">5</span>`, K.planSteps(s)],
    ...K.planSections(s).map(([k, t, , b]) => [k, t, b]),
  ];
  return planView(
    s,
    title,
    `${planCrumbs}${planHead(s)}<div class="split"><aside class="rail-c" aria-label="The decision">${sentence(s)}${s === "approved" ? K.approvedBand : ""}${s === "running" ? K.planProgress() : ""}${K.planFacts(s, "stack")}${K.planActions(s)}</aside><div class="pane">${tabs(`p-${s}`, secs, "steps", "Plan detail")}${panels(`p-${s}`, secs, "steps")}</div></div>`,
  );
}
function cRunbook([screen, title]) {
  const at = K.RB_AT[screen];
  const sel = at.wait ?? (at.run === "finished" ? 3 : 0);
  const group = `r-${screen}`;
  const st = K.rbStatus(screen);
  const list = K.RB_STEPS.map((s, i) => {
    const state = K.rbStepState(screen, i);
    return `<button type="button" role="tab" class="rstep" data-state="${state}" data-tab="${group}:${i}" aria-selected="${i === sel}"><span class="stp-n mono">${i + 1}</span>${mark(`step:${state}`, { compact: true })}<span class="rstep-t"><span class="stp-t">${s.text}</span><span class="muted rstep-s">${state === "done" ? s.result : s.kind === "command" ? "needs your approval" : "reads, runs on its own"}</span></span></button>`;
  }).join("");
  const stepPanel = (s, i) => {
    const state = K.rbStepState(screen, i);
    const body =
      state === "needs"
        ? K.rbApproval(screen, i)
        : state === "done"
          ? `<p class="result">${mark("step:done")}<span>${s.result}</span></p>${s.cmd ? K.pre(s.cmd, "cmdtext") : ""}${K.rbOutput(i, true)}`
          : `${s.cmd ? K.pre(s.cmd, "cmdtext") : ""}<p class="muted">${s.kind === "command" ? "Waits for your approval when the run reaches it." : "Runs on its own when the run reaches it."}</p>`;
    return [
      String(i),
      "",
      `<h2 class="pane-h">Step ${i + 1}: ${s.text}</h2><p class="muted">${s.note}</p>${body}`,
    ];
  };
  const items = K.RB_STEPS.map(stepPanel);
  const railTop =
    at.run === "none"
      ? `<p class="brief-s">${K.RB.intro}</p>${K.rbStart()}`
      : at.run === "finished"
        ? K.rbDoneBand
        : `<div class="rail-status"><p class="strong">${st.text}</p><p class="muted">${st.sub}</p></div>`;
  return rbView(
    screen,
    title,
    `${rbCrumbs}${rbHead(screen)}<div class="split"><aside class="rail-c" aria-label="The run">${railTop}<div class="rsteps" role="tablist" aria-label="Steps" aria-orientation="vertical">${list}</div><p class="rail-foot">${inert("Earlier runs (3)")}</p></aside><div class="pane step-pane">${panels(group, items, String(sel))}</div></div>`,
  );
}

// ======================================================================================================
export const PROFILES = {
  plan: {
    id: "plans.plan",
    icon: "plan",
    label: K.PLAN.title,
    tools: 4,
    suggestions: [
      ["Explain this plan in plain words", "read"],
      ["What did the last drill of this VM find?", "read"],
      ["What happens if a check fails?", "read"],
    ],
    limit: "The assistant can explain a plan. It cannot approve or run one.",
  },
  runbook: {
    id: "automation.runbook",
    icon: "runbook",
    label: K.RB.title,
    tools: 5,
    suggestions: [
      ["What will step 3 remove?", "read"],
      ["How full was this disk a week ago?", "read"],
    ],
    limit: "The assistant can read the run. It cannot approve a command.",
  },
};
const make = (key, title, lead, plan, runbook) => ({
  key,
  title,
  lead,
  home: "review",
  profiles: PROFILES,
  views: [...PLAN_SCREENS.map(plan), ...RB_SCREENS.map(runbook)],
});

export const SCREENS = [...PLAN_SCREENS, ...RB_SCREENS];
export const optionA = () =>
  make(
    "a",
    "A. Drawers",
    "One column. The brief and the buttons, then closed drawers that open in place.",
    aPlan,
    aRunbook,
  );
export const optionB = () =>
  make(
    "b",
    "B. Focus",
    "One stage at a time. One card, one question. The full plan sits behind one control.",
    bPlan,
    bRunbook,
  );
export const optionC = () =>
  make(
    "c",
    "C. Rail",
    "Two panes. The decision stays in a rail; the detail is in tabs beside it.",
    cPlan,
    cRunbook,
  );
export { esc };
