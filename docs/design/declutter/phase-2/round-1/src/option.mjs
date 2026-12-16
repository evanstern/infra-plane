// Phase 2, round 1: the plan outside its own page. One block, the phase 1 brief cut to fit, is
// drawn in the conversation, in an Inbox item, in the plans list and on the Timeline.
import { view } from "../../../../context-engines/round-1/src/frame.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mark, mono, btn, more, band, inert } = K;
const VM = "vm-example-05";
const note = (t) => `<p class="mock-note"><span>Mock-up note</span> ${t}</p>`;

// ---- The plan block ------------------------------------------------------------------------------------
const FACTS = [
  ["Backup", `<span class="strong">Tue 15 Dec, 11:18 PM</span> <span class="muted">· 38 GB</span>`],
  [
    "Into",
    `<span class="strong">Temporary VM 9901</span> <span class="muted">· network off</span>`,
  ],
  ["Touches", `Nothing on ${mono(VM)}`],
];
const foot = `<footer class="pb-foot">${inert("5 steps")}<span aria-hidden="true">·</span>${inert("Exactly what will run")}<span class="grow"></span>${inert("Open the plan")}</footer>`;
const head = (title, m) =>
  `<header class="pb-head">${icon("plan")}<span class="pb-t">${title}</span>${m}</header>`;

/** The block in one state. `runHere`: whether Run is offered in the block (question Q1). */
export function block(state, opts = {}) {
  const runHere = opts.runHere !== false;
  const title = `Restore drill: ${VM}`;
  let body;
  if (state === "review")
    body = `<p>Restores last night's backup into a temporary VM, checks that it boots, then removes it.</p>${K.facts(FACTS, "tight")}<p class="pb-more">${more("2 more facts", "Takes about 12 min. Leaves a restore proof; the temporary VM is removed at the end.")}</p><div class="acts">${runHere ? `${btn("Approve and run", "", "primary")}${btn("Approve only", "")}` : btn("Approve", "", "primary")}${btn("Reject", "", "ghost")}</div>`;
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
  return `<section class="pblock" data-state="${state}">${opts.bare ? "" : head(title, mark(m))}<div class="pb-body">${body}</div>${foot}</section>`;
}
const destructive = `<section class="pblock" data-state="destructive">${head("Roll back vm-example-02 to “before-upgrade”", mark("plan:pending"))}<div class="pb-body">${band("warn", `${icon("TriangleAlert")}<div><p class="strong">Destructive. Everything on the VM since Sun 13 Dec, 9:02 AM is lost.</p><p class="muted">A destructive plan is reviewed and approved on its own page.</p></div>`)}<div class="acts"><a class="btn primary" href="#" data-inert>Review on the plan page</a></div></div></section>`;

// ---- Screens ---------------------------------------------------------------------------------------------
const chat = view(
  "chat",
  { here: "plan", tree: false, nav: "", title: "In a conversation" },
  `<div class="col-a">${note("The plan block as the assistant shows it. It is the plan page's brief, cut to three facts. The links at its foot open the plan page on that tab.")}<div class="msg user"><p>Plan a restore drill for vm-example-05 from last night's backup.</p></div><div class="msg bot"><p>Here is the plan. Nothing runs until you approve it.</p>${block("review")}</div></div>`,
);

const cell = (label, html) => `<div class="gal-cell"><p class="gal-l">${label}</p>${html}</div>`;
const states = view(
  "block-states",
  { here: "plan", tree: false, nav: "", title: "The block in every state" },
  `${note("One block, six states. The two in the middle row are question Q1: after Approve only, may the plan be run from the block, or only from the plan page?")}<div class="gal">${cell("Waiting for approval", block("review"))}${cell("Running", block("running"))}${cell("Q1, recommended: approved, run from here", block("approved"))}${cell("Q1, the other way: approved, run on the plan page", block("approved", { runHere: false }))}${cell("Finished", block("done"))}${cell("A destructive plan: never approved here", destructive)}</div>`,
);

const item = (o) =>
  `<li><details class="stp inbox-it"${o.open ? " open" : ""}><summary>${icon(o.icon, "it-ic")}<span class="stp-t"><span class="it-t">${o.title}</span><span class="muted it-s">${o.sub}</span></span>${o.mark}<span class="stp-time muted">${o.since}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${o.body}</div></details></li>`;
const group = (label, n, items) =>
  `<section class="igroup"><h2 class="sec-h">${label} <span class="mono">${n}</span></h2><ol class="stps">${items.map(item).join("")}</ol></section>`;
const inbox = view(
  "inbox",
  { here: "plan", tree: false, nav: "inbox", title: "In the Inbox" },
  `<div class="col-a">${note("A plan that waits for you is one Inbox item, and it opens in place to the same block. An approved plan that has not run is an item too, so it cannot be forgotten.")}<header class="brief-head"><h1>Inbox</h1></header>${group(
    "Cannot wait",
    1,
    [
      {
        icon: "plan",
        title: `Restore drill: ${VM}`,
        sub: "Approved, not run yet. The approval lapses in 9 min.",
        mark: mark("plan:approved", { compact: true }),
        since: "4 min",
        open: true,
        body: block("approved", { bare: true }),
      },
    ],
  )}${group("This week", 3, [
    {
      icon: "runbook",
      title: "Reclaim Docker disk space: step 3 waits for you",
      sub: `Remove images no container uses, on ${"vm-example-03"}`,
      mark: mark("step:needs", { compact: true }),
      since: "12 min",
      body: `<p class="muted">Removes only images older than a week that no container uses.</p>${K.rbApproval("rb-output", 2)}`,
    },
    {
      icon: "plan",
      title: "Patch vm-example-03",
      sub: "14 packages, no reboot expected",
      mark: mark("plan:pending", { compact: true }),
      since: "2 h",
      body: `<p class="muted">The same block, for this plan.</p>`,
    },
    {
      icon: "cert",
      title: "Certificate for app.example.internal expires in 12 days",
      sub: "Renewal has not been planned",
      mark: "",
      since: "1 d",
      body: `<p class="muted">Not a plan: this item opens to its evidence, as built.</p>`,
    },
  ])}</div>`,
);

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
    "Patch vm-example-03",
    "14 packages, no reboot expected",
    "schedule",
    "2 h ago",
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
    mark("plan:done"),
    "Snapshot vm-example-02 “before-upgrade”",
    "Taken before the upgrade plan",
    "assistant",
    "Sun 13 Dec",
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
  { here: "plan", tree: false, nav: "plans", title: "The plans list" },
  `<div class="col-a">${note("The list opens on what needs you. A row is the plan's title and its first fact, not its action id and VM number.")}<header class="brief-head"><h1>Plans</h1></header><div class="tabbed">${R.tabs("plans", ptabs, "needs", "Plans by state")}${R.panels("plans", ptabs, "needs")}</div></div>`,
);

const trow = (time, m, text, meta, life) =>
  life
    ? `<li><details class="stp"${life.open ? " open" : ""}><summary><span class="mono muted tl-t">${time}</span>${m}<span class="stp-t">${text}</span><span class="stp-time muted">${meta}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b"><ul class="hist">${life.rows.map(([t, w]) => `<li><span class="mono muted">${t}</span><span>${w}</span></li>`).join("")}</ul><p>${inert("Open the plan")}</p></div></details></li>`
    : `<li><div class="trow"><span class="mono muted tl-t">${time}</span>${m}<span class="stp-t">${text}</span><span class="stp-time muted">${meta}</span></div></li>`;
const dot = `<span class="pill compact" data-hue="neutral" data-rung="pale" aria-hidden="true">${icon("Circle:ring")}</span>`;
const timeline = view(
  "timeline",
  { here: "plan", tree: false, nav: "timeline", title: "On the Timeline" },
  `<div class="col-a">${note("One row for one plan, showing where it ended. Today a plan is three or four rows: proposed, approved, applied. Those open in place (question Q3).")}<header class="brief-head"><h1>Timeline</h1></header><h2 class="sec-h">Tue 15 Dec</h2><ol class="stps">${trow(
    "11:44 PM",
    mark("proof:passed", { compact: true }),
    `Restore drill: ${VM} passed`,
    "11 min 42 s · operator",
    {
      open: true,
      rows: [
        ["11:29 PM", "operator proposed the plan from the Backups tab"],
        ["11:31 PM", "operator approved version 1"],
        ["11:32 PM", "operator started the run"],
        ["11:44 PM", "infra-plane recorded the proof: passed"],
      ],
    },
  )}${trow("11:18 PM", dot, `Backup of ${VM} finished`, "38 GB · schedule")}${trow(
    "11:03 PM",
    mark("plan:done", { compact: true }),
    "Ran a command on vm-example-03",
    "exit code 0 · operator",
    {
      rows: [
        ["11:02 PM", "the runbook Reclaim Docker disk space proposed the plan"],
        ["11:03 PM", "operator approved and ran it"],
        ["11:03 PM", "finished, exit code 0"],
      ],
    },
  )}${trow("9:40 PM", dot, "Image update found for stack-example", "1 image · registry check")}${trow(
    "6:12 PM",
    mark("plan:rejected", { compact: true }),
    "Reboot vm-example-01 was rejected",
    "operator",
    {
      rows: [
        ["6:10 PM", "assistant proposed the plan for operator"],
        ["6:12 PM", "operator rejected it; nothing ran"],
      ],
    },
  )}</ol></div>`,
);

export const option = () => ({
  key: "p2",
  title: "Phase 2: a plan outside its page",
  home: "chat",
  profiles: R.PROFILES,
  views: [chat, states, inbox, plans, timeline],
});
