// Phase 2, round 1: the plan outside its own page. One block, the phase 1 brief cut to fit, is
// drawn in the conversation, in an Inbox item, in the plans list and on the Timeline.
import { view } from "../../../../context-engines/round-1/src/frame.mjs";
import { flag, pageHead } from "../../../../context-engines/round-1/src/kit.mjs";
import * as F from "../../../../product/confirmed/src/fixture.mjs";
import { timelineBody } from "../../../../product/confirmed/src/screens.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mark, mono, btn, more, band, inert } = K;
const VM = "vm-example-05";
const note = (t, cls = "") => `<p class="mock-note ${cls}"><span>What changes here</span> ${t}</p>`;

// ---- The plan block ------------------------------------------------------------------------------------
const FACTS = [
  ["Backup", `<span class="strong">Tue 15 Dec, 11:18 PM</span> <span class="muted">· 38 GB</span>`],
  [
    "Into",
    `<span class="strong">Temporary VM 9901</span> <span class="muted">· network off</span>`,
  ],
  ["Touches", `Nothing on ${mono(VM)}`],
];
const head = (title, m) =>
  `<header class="pb-head">${icon("plan")}<span class="pb-t">${title}</span>${m}</header>`;

const DRILL = {
  title: `Restore drill: ${VM}`,
  sentence:
    "Restores last night's backup into a temporary VM, checks that it boots, then removes it.",
  facts: FACTS,
  moreLabel: "2 more facts",
  more: "Takes about 12 min. Leaves a restore proof; the temporary VM is removed at the end.",
  steps: 5,
};
const DEPLOY = {
  title: "Deploy media-server 1.43.0",
  sentence: "Pulls the new image and restarts the media-server stack with it.",
  facts: [
    [
      "Image",
      `<span class="strong">1.42.1 to 1.43.0</span> <span class="muted">· published 5 h ago</span>`,
    ],
    ["On", `${mono("media-server")} <span class="muted">· on vm-example-02</span>`],
    ["Touches", "Restarts media-server: about 20 s of downtime"],
  ],
  moreLabel: "2 more facts",
  more: "Takes about 2 min. The old image is kept, so a rollback is one plan away.",
  steps: 3,
};

/** The block in one state. `runHere`: whether Run is offered in the block (question Q1). */
export function block(state, opts = {}) {
  const runHere = opts.runHere !== false;
  const P = opts.plan ?? DRILL;
  const foot = `<footer class="pb-foot">${inert(`${P.steps} steps`)}<span aria-hidden="true">·</span>${inert("Exactly what will run")}<span class="grow"></span>${inert("Open the plan")}</footer>`;
  let body;
  if (state === "review")
    body = `<p>${P.sentence}</p>${K.facts(P.facts, "tight")}<p class="pb-more">${more(P.moreLabel, P.more)}</p><div class="acts">${runHere ? `${btn("Approve and run", "", "primary")}${btn("Approve only", "")}` : btn("Approve", "", "primary")}${btn("Reject", "", "ghost")}</div>`;
  else if (state === "approved")
    body = `${band("wait", `${icon("Hourglass")}<div><p class="strong">Approved. Nothing has run yet.</p><p class="muted">The approval lapses in 9 min.</p></div>`)}<div class="acts">${runHere ? btn("Run now", "", "primary") : `<a class="btn primary" href="#" data-inert>Run it on the plan page</a>`}${btn("Withdraw approval", "", "ghost")}</div>`;
  else if (state === "running")
    body = `<div class="progress"><p class="progress-h"><span class="strong">Step 3 of 5: running the checks</span><span class="muted">2 of 3 passed</span></p>${K.bar(67, "Checks passed: 2 of 3")}</div><p class="muted">It keeps running if you leave. The result will appear here.</p>`;
  else
    body = `<p><span class="strong">The backup restores and boots.</span> 3 of 3 checks passed in 11 min 42 s. Temporary VM 9901 was removed.</p><div class="acts">${btn("See the restore proof", "")}</div>`;
  const m = {
    review: "plan:pending",
    approved: "plan:approved",
    running: "plan:running",
    done: "proof:passed",
  }[state];
  return `<section class="pblock" data-state="${state}">${opts.bare ? "" : head(P.title, mark(m))}<div class="pb-body">${body}</div>${foot}</section>`;
}
const destructive = `<section class="pblock" data-state="destructive">${head("Roll back vm-example-02 to “before-upgrade”", mark("plan:pending"))}<div class="pb-body">${band("warn", `${icon("TriangleAlert")}<div><p class="strong">Destructive. Everything on the VM since Sun 13 Dec, 9:02 AM is lost.</p><p class="muted">A destructive plan is reviewed and approved on its own page.</p></div>`)}<div class="acts"><a class="btn primary" href="#" data-inert>Review on the plan page</a></div></div></section>`;

// ---- Screens ---------------------------------------------------------------------------------------------
// Each page is the confirmed design's page, whole. What this round changes is inside a dashed
// outline with a "Changed" or "New" tag; everything outside the outline is as it is today.
const chg = (html, tag = "Changed") => `<div class="chg" data-tag="${tag}">${html}</div>`;
const cell = (label, html) => `<div class="gal-cell"><p class="gal-l">${label}</p>${html}</div>`;

// The Inbox: the list on the left, the selected item's evidence on the right, as built.
const NEW_ITEM = {
  id: "approved",
  pill: null,
  title: `Restore drill: ${VM}`,
  entity: VM,
  since: "4 min",
  sinceLabel: "approved, not run yet",
  action: "Run it",
};
const inboxItem = (i, n, current = false) =>
  `<li><a class="inbox-item" href="#" data-inert${current ? ' aria-current="true"' : ""}><span class="ii-rank mono" aria-hidden="true">${n}</span><span class="ii-body"><span class="ii-top">${i.pill ? flag(i.pill) : mark("plan:approved")}<span class="ii-since muted">${i.since} ${i.sinceLabel}</span></span><span class="ii-title">${i.title}</span><span class="ii-meta"><span class="mono muted">${i.entity}</span><span class="ii-action">${i.action}${icon("chevron")}</span></span></span></a></li>`;
function inboxList() {
  let n = 0;
  return F.INBOX_GROUPS.map(([k, label]) => {
    const items = F.INBOX.filter((i) => i.group === k);
    const extra =
      k === "now" ? chg(`<ol class="inbox-items">${inboxItem(NEW_ITEM, ++n)}</ol>`, "New") : "";
    const count = items.length + (k === "now" ? 1 : 0);
    return `<section class="inbox-group" data-rank="${k}"><h2><span>${label} <span class="n mono">${count}</span></span></h2>${extra}<ol class="inbox-items">${items.map((i) => inboxItem(i, ++n, i.id === "deploy")).join("")}</ol></section>`;
  }).join("");
}
const reason = (label) => `<button type="button" class="btn">${label}</button>`;
const evFacts = (rows) =>
  `<table class="tbl compact ev-facts"><thead><tr><th scope="col">Fact</th><th scope="col">Source</th><th scope="col">Age</th></tr></thead><tbody>${rows.map(([f, src, a]) => `<tr><td>${f}</td><td class="mono muted">${src}</td><td class="mono muted">${a}</td></tr>`).join("")}</tbody></table>`;
const deployItem = F.INBOX.find((i) => i.id === "deploy");
const evidence = `<article class="evidence">
<div class="ev-bar"><a href="#" data-inert class="btn ev-back">${icon("back")}Inbox</a><span class="muted">Item 2 of ${F.INBOX.length + 1} · Cannot wait</span></div>
<header class="ev-head">${flag(deployItem.pill)}<h2>${deployItem.title}</h2><p class="muted ev-sub"><span class="mono">${deployItem.entity}</span><span>${deployItem.since} ${deployItem.sinceLabel}</span></p></header>
${chg(block("review", { plan: DEPLOY, bare: true }))}
<div class="ev-actions" role="group" aria-label="Actions for this item"><button type="button" class="btn">${icon("sparkles")}Ask about this</button>${reason("Snooze")}${reason("Dismiss")}</div>
<section aria-label="Evidence"><h3 class="ev-h">Evidence</h3>${evFacts([
  [
    "Image media-server 1.43.0 is published; 1.42.1 is running",
    "registry.example.internal",
    "5 h ago",
  ],
  ["plan-0041 was proposed by agent-updater and expires at 15:05", "plans", "1 h 15 m ago"],
  ["media-server health check is up", "checks", "20 s ago"],
])}</section>
<section aria-label="Changelog"><h3 class="ev-h">What 1.43.0 changes</h3><ul class="bullets">${F.CHANGELOG.map((c) => `<li>${c}</li>`).join("")}</ul></section>
</article>`;
const inbox = {
  id: "inbox",
  here: "plan",
  tree: false,
  nav: "inbox",
  title: "Inbox (the whole page)",
  anchors: [],
  html: `<section class="view" id="inbox" data-view="inbox">${note("This is the Inbox as it is today: the list, the evidence pane, Ask, Snooze, Dismiss. Two things change, both outlined. In the evidence pane, the plan's summary and buttons replace the single “Review and approve plan-0041” button, so a plan can be approved without leaving the Inbox. In the list, an approved plan that has not run becomes an item.", "wide")}<div class="inbox p2-inbox"><div class="inbox-list"><div class="inbox-head"><h1>Inbox</h1><p class="muted">${F.INBOX.length + 1} items need you, one per decision.</p></div><div class="inbox-ranked">${inboxList()}</div><p class="inbox-foot muted">Snoozed: 0. Dismissed this week: 2. ${inert("Show")}</p></div><div class="inbox-detail">${evidence}</div></div></section>`,
};

// The Timeline: the page as built, with one merged row for one plan.
const life = [
  ["13:57", "operator proposed the plan from the Backups tab"],
  ["13:59", "operator approved version 1"],
  ["14:00", "operator started the run"],
  ["14:12", "infra-plane recorded the proof: passed"],
];
const mergedRow = `<li class="tl-row tl-merged"><details class="tl-plan" open><summary><time class="mono tl-time">14:12</time><span class="tl-actor">${K.actor(["operator", F.OPERATOR])}</span><span class="tl-kind">${icon("plan")}</span><span class="tl-text">Restore drill: ${VM} passed <span class="muted">· 11 min 42 s</span></span><span class="tl-end">${mark("proof:passed")}${icon("chevron", "dz-caret")}</span></summary><ul class="hist">${life.map(([t, w]) => `<li><span class="mono muted">${t}</span><span>${w}</span></li>`).join("")}</ul><p>${inert("Open the plan")}</p></details></li>`;
const timeline = view(
  "timeline",
  { here: "plan", tree: false, nav: "timeline", title: "Timeline (the whole page)" },
  `${note("This is the Timeline as it is today, with its filters and every other row untouched. One thing changes, outlined: a plan is one row saying where it ended, instead of a row each for proposed, approved and applied. Those events open in place.")}${pageHead("Timeline", "What changed, who or what changed it, in one list.", `<button type="button" class="btn">${icon("sparkles")}Ask about the timeline</button>`)}${timelineBody().replace('<ol class="tl-list">', `<ol class="tl-list">${chg(`<ol class="tl-list">${mergedRow}</ol>`)}`)}`,
);

// The plans list: the page as built is one table behind a filter form.
const prow = (m, title, fact, by, when) =>
  `<li><a href="#" data-inert class="prow">${m}<span class="prow-t"><span class="it-t">${title}</span><span class="muted it-s">${fact}</span></span><span class="muted prow-by">${by}</span><span class="muted prow-when">${when}</span></a></li>`;
const NEEDS = [
  prow(
    mark("plan:approved"),
    `Restore drill: ${VM}`,
    "Backup of Tue 15 Dec, 11:18 PM into temporary VM 9901",
    "operator",
    "4 min ago",
  ),
  prow(
    mark("plan:pending"),
    "Deploy media-server 1.43.0",
    "Image 1.42.1 to 1.43.0, about 20 s of downtime",
    "agent-updater",
    "1 h 15 m ago",
  ),
];
const RUNNING = [
  prow(
    mark("plan:running", { label: "step 2 of 3" }),
    "Back up vm-example-01",
    "To backup-store-01, about 40 min left",
    "schedule",
    "started 11:00 PM",
  ),
];
const FINISHED = [
  prow(
    mark("plan:done"),
    "Run a command on vm-example-03",
    `${mono("docker system df")} · exit code 0`,
    "operator",
    "11:03 PM",
  ),
  prow(
    mark("proof:passed"),
    "Restore drill: vm-example-04",
    "Backup of Mon 14 Dec, 11:16 PM restores and boots",
    "operator",
    "yesterday",
  ),
  prow(
    mark("plan:rejected"),
    "Reboot vm-example-01",
    "Rejected; nothing ran",
    "assistant",
    "yesterday",
  ),
];
const plist = (rows) => `<ul class="plist">${rows.join("")}</ul>`;
const ptabs = [
  ["needs", `Needs you <span class="n mono">2</span>`, plist(NEEDS)],
  ["running", `Running <span class="n mono">1</span>`, plist(RUNNING)],
  ["finished", "Finished", plist(FINISHED)],
  ["all", "All", plist([...NEEDS, ...RUNNING, ...FINISHED])],
];
const plans = view(
  "plans",
  { here: "plan", tree: false, nav: "plans", title: "Plans (the whole page)" },
  `${note("This is the whole Plans page. Today it is a filter form (status, VM) above one table of Created, Action id, VM number, Status and Requested by. The filter by VM stays. Two things change, outlined: the status filter becomes tabs that open on what needs you, and a row shows the plan's title and first fact instead of its action id.")}${pageHead("Plans", "Every plan, and where it stands.")}<div class="filters"><label class="p2-filter"><span class="muted">VM or service</span><input type="text" placeholder="Any"></label><span class="grow"></span><span class="muted">Newest first</span></div>${chg(`<div class="tabbed">${R.tabs("plans", ptabs, "needs", "Plans by state")}${R.panels("plans", ptabs, "needs")}</div>`)}`,
);

// The block on its own: a component sheet, not a page.
const states = view(
  "block-states",
  { here: "plan", tree: false, nav: "", title: "The plan block, on its own (not a page)" },
  `${note("Not a page of the app. This sheet shows the one new piece, the plan block, in each of its states. It is what the outlined areas on the other screens hold, and what the assistant shows in a conversation in place of today's plan block. The two in the middle row are question Q1.")}<div class="gal">${cell("Waiting for approval", block("review"))}${cell("Running", block("running"))}${cell("Q1, recommended: approved, run from here", block("approved"))}${cell("Q1, the other way: approved, run on the plan page", block("approved", { runHere: false }))}${cell("Finished", block("done"))}${cell("A destructive plan: never approved here", destructive)}</div>`,
);

export const option = () => ({
  key: "p2",
  title: "Phase 2: a plan outside its page",
  home: "inbox",
  profiles: R.PROFILES,
  views: [inbox, plans, timeline, states],
});
