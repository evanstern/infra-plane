// Phase 3, round 1: the Automation page (was Agents) and the agent run page. Each is drawn twice:
// as proposed, and as it is today, so the two can be compared screen for screen.
import { view } from "../../../../context-engines/round-1/src/frame.mjs";
import { crumbs, pageHead, pill } from "../../../../context-engines/round-1/src/kit.mjs";
import * as F from "../../../../product/confirmed/src/fixture.mjs";
import { block } from "../../../phase-2/round-1/src/option.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mark, mono, btn, more, band, inert, actor, esc, to } = K;
const note = (t, label = "What changes here") =>
  `<p class="mock-note"><span>${label}</span> ${t}</p>`;
const n = (v) => `<span class="n mono">${v}</span>`;
const RUN_T = "Investigate: “photos is slow”";

// ---- Fixture: what the built page lists today ----------------------------------------------------------
const RUNS = [
  [
    "input-required",
    "Investigation",
    "agent-investigator",
    RUN_T,
    7,
    "12 min ago",
    "Waits for you",
  ],
  ["completed", "Check", "agent-updater", "Check vm-example-02 for updates", 4, "1 h 20 m ago", ""],
  ["completed", "Digest", "agent-reporter", "Write the weekly digest", 11, "Mon 7:00 AM", ""],
  ["failed", "Check", "agent-updater", "Check vm-example-05 for updates", 2, "Sun 3:10 AM", ""],
  ["completed", "Check", "agent-updater", "Check vm-example-01 for updates", 5, "Sun 3:00 AM", ""],
];
const SCHEDULES = [
  ["Check every source", "Source check", "Every 15 minutes", "in 6 min", "done", "9 min ago"],
  ["Nightly backups", "Backup", "Every day at 11:00 PM", "today, 11:00 PM", "done", "yesterday"],
  ["Weekly digest", "Digest", "Mondays at 7:00 AM", "Mon 21 Dec, 7:00 AM", "done", "Mon 7:00 AM"],
  ["Update check", "Agent check", "Sundays at 3:00 AM", "Sun 20 Dec, 3:00 AM", "failed", "Sun"],
  ["Monthly restore drill", "Restore drill", "First Saturday at 9:00 AM", null, "todo", null],
];
const RUNBOOKS = [
  ["Check a host's disk space", "docs/runbooks/disk-space.md", "3 of 4", "3 Dec, finished"],
  ["A service is slow", "docs/runbooks/slow-service.md", "4 of 6", "12 min ago, open"],
  ["Renew a certificate by hand", "docs/runbooks/renew-cert.md", "0 of 5", "never"],
];
const REPORTS = [
  ["Week of 7 Dec", 14, "Mon 14 Dec, 7:00 AM", "2 failed backups, 1 drift, 3 deploys"],
  ["Week of 30 Nov", 9, "Mon 7 Dec, 7:00 AM", "Nothing failed. 1 deploy"],
  ["Week of 23 Nov", 12, "Mon 30 Nov, 7:00 AM", "1 unverified backup, 2 deploys"],
];
const lastMark = (st) =>
  st === "failed"
    ? pill("Run", "failed")
    : st === "todo"
      ? `<span class="muted">never run</span>`
      : mark("step:done");

// ---- Automation, as it is today: four sections stacked on one page -------------------------------------
const tbl = (label, head, rows) =>
  `<div class="tbl-wrap"><table class="tbl" aria-label="${label}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const sb = (l, ic) => `<button type="button" class="btn sm">${ic ? icon(ic) : ""}${l}</button>`;
const todaySchedule = ([t, job, cad, next, st, at]) =>
  `<li class="t-sched"><div class="t-sched-g"><div><p class="strong">${t}</p><p class="muted">${job}</p></div><p>${cad}</p><p>${next ? `Next run ${next}` : `<span class="muted">Paused</span>`}</p><p>${lastMark(st)} <span class="muted">${at ?? ""}</span></p></div><div class="acts tight">${sb("Runs", "chevron")}${sb("Edit")}${sb(next ? "Pause" : "Resume")}${sb("Run now")}${sb("Delete")}</div></li>`;
const todayBody = `<div class="t-head"><h1>Automation</h1>${inert("Agent keys")}</div><p class="muted">Agent runs, schedules and reports</p><p class="t-nav">${inert("Runs")}${inert("Schedules")}${inert("Reports")}</p>
<h2 class="t-h">Runs</h2>${tbl(
  "Runs",
  ["Run", "Kind", "Agent", "Asked", "Tool calls", "Started"],
  RUNS.map(([st, kind, agent, task, calls, when]) => [
    pill("Run", st),
    kind,
    actor(["agent", agent]),
    inert(task),
    `${calls} tool calls`,
    `<span class="muted">${when}</span>`,
  ]),
)}<p>${sb("Load more")}</p>
<div class="t-head"><h2 class="t-h">Schedules</h2><button type="button" class="btn primary">New schedule</button></div><ul class="t-scheds">${SCHEDULES.map(todaySchedule).join("")}</ul>
<h2 class="t-h">Runbooks</h2><p class="muted">Procedures read from the knowledge sources. Steps marked runnable can be run from here.</p>${tbl(
  "Runbooks",
  ["Runbook", "Source", "Runnable steps", "Last run"],
  RUNBOOKS.map(([t, src, steps, last]) => [
    inert(t),
    mono(src),
    steps,
    `<span class="muted">${last}</span>`,
  ]),
)}
<div class="t-head"><h2 class="t-h">Reports</h2><button type="button" class="btn primary">Write a digest now</button></div>${tbl(
  "Reports",
  ["Digest", "Facts", "Written"],
  REPORTS.map(([t, facts, when]) => [
    inert(t),
    `${facts} facts`,
    `<span class="muted">${when}</span>`,
  ]),
)}`;
const today = view(
  "automation-today",
  { here: "plan", tree: false, nav: "agents", title: "Automation, as it is today" },
  `${note("Nothing. This is the page as built, for comparison: four sections stacked on one long page (Runs, Schedules, Runbooks, Reports), a row of in-page links that leaves Runbooks out, six columns for a run, and five buttons on every schedule.", "As built")}<div class="today">${todayBody}</div>`,
);

// ---- Automation, proposed: one line on what needs you, then the four sections as tabs ------------------
const row = (m, title, sub, by, when, target = "") =>
  `<li><a href="#${target}"${target ? "" : " data-inert"} class="prow">${m}<span class="prow-t"><span class="it-t">${title}</span><span class="muted it-s">${sub}</span></span><span class="muted prow-by">${by}</span><span class="muted prow-when">${when}</span></a></li>`;
const list = (rows) => `<ul class="plist">${rows.join("")}</ul>`;
const runRows = RUNS.map(([st, kind, agent, task, calls, when, wait]) =>
  row(
    pill("Run", st),
    esc(task),
    wait
      ? "Proposed a plan and waits for your approval"
      : st === "failed"
        ? "Stopped: the VM did not answer"
        : `${kind} · ${calls} tool calls`,
    agent,
    when,
    wait ? "run" : st === "completed" && kind === "Check" && calls === 4 ? "run-done" : "",
  ),
);
const menu = (items) =>
  `<details class="menu row-menu"><summary class="btn sm" aria-label="More actions">${icon("menu")}</summary><div class="menu-pop"><ul>${items.map((i) => `<li><a href="#" data-inert>${i}</a></li>`).join("")}</ul></div></details>`;
const schedRow = ([t, job, cad, next, st, at], open = false) =>
  `<li><details class="stp sched"${open ? " open" : ""}><summary><span class="prow-t"><span class="it-t">${t}</span><span class="muted it-s">${cad}</span></span><span class="sched-next">${next ? `<span class="muted">Next</span> ${next}` : `${icon("stop")}<span class="muted">Paused</span>`}</span><span class="sched-last">${lastMark(st)}${at ? `<span class="muted">${at}</span>` : ""}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b"><p class="muted">Runs the job “${job}”. Its last five runs:</p><ul class="hist">${[
    ["Sun 13 Dec, 3:00 AM", "failed after 41 s: vm-example-05 did not answer"],
    ["Sun 6 Dec, 3:00 AM", "done in 2 min 10 s"],
    ["Sun 29 Nov, 3:00 AM", "done in 2 min 4 s"],
  ]
    .map(([w, r]) => `<li><span class="mono muted">${w}</span><span>${r}</span></li>`)
    .join(
      "",
    )}</ul></div></details><div class="sched-acts">${btn(next ? "Run now" : "Resume", "", "sm")}${menu(["Edit", next ? "Pause" : "Run now", "Delete"])}</div></li>`;
const tabHead = (text, action) =>
  `<div class="tab-head"><p class="muted">${text}</p>${action ? `<button type="button" class="btn">${action}</button>` : ""}</div>`;
const atabs = [
  [
    "runs",
    `Runs ${n(1)}`,
    `${tabHead("What agents were asked to do, newest first.")}${list(runRows)}<p class="more-row">${inert("Show older runs")}</p>`,
  ],
  [
    "schedules",
    `Schedules ${n(1)}`,
    `${tabHead("Jobs that run on their own. A row opens to its last runs.", "New schedule")}<ul class="plist scheds">${SCHEDULES.map((s) => schedRow(s, s[4] === "failed")).join("")}</ul>`,
  ],
  [
    "runbooks",
    "Runbooks",
    `${tabHead("Procedures read from your knowledge sources.")}${list(
      RUNBOOKS.map(([t, , steps, last], i) =>
        row(
          i === 1 ? mark("run:open") : mark("run:none"),
          t,
          steps.startsWith("0")
            ? "Read only: none of its steps can be run from here"
            : `${steps} steps can be run from here`,
          "",
          `Last run ${last.split(",")[0]}`,
        ),
      ),
    )}`,
  ],
  [
    "reports",
    "Reports",
    `${tabHead("The weekly digest: what changed, failed, drifted or is unverified.", "Write a digest now")}${list(REPORTS.map(([t, , when, sum]) => row(icon("report", "it-ic"), t, sum, "", when)))}`,
  ],
];
const needs = `<section class="needs" aria-label="Needs you"><h2>${icon("Hand")}Needs you</h2><ul><li>${pill("Run", "input-required")}<span>${to("run", RUN_T)} proposed a plan and waits for your approval.</span></li><li>${pill("Run", "failed")}<span>The schedule <span class="strong">Update check</span> failed on Sunday. ${inert("See why")}</span></li></ul></section>`;
const automation = view(
  "automation",
  { here: "plan", tree: false, nav: "agents", title: "Automation, proposed" },
  `${note("The whole page. Runs, Schedules, Runbooks and Reports become tabs, so the page is one list at a time instead of four stacked. On top, one short list says what needs you. A row is one line: its state, a title and one fact. A schedule shows one button, with Edit, Pause and Delete in a menu. Compare with “Automation, as it is today” in the Screen menu.")}${pageHead("Automation", "What runs on its own, and what agents did.")}${needs}<div class="tabbed">${R.tabs("auto", atabs, "runs", "Automation sections")}${R.panels("auto", atabs, "runs")}</div><p class="foot-links muted">Agent keys moved to Settings. ${inert("Open agent keys")}</p>`,
);

// ---- The run page, proposed: a brief, the plan to approve in place, then tabs --------------------------
const r = F.RUN;
const callRow = (c, i, open = false) =>
  `<li><details class="stp" data-state="done"${open ? " open" : ""}><summary><span class="stp-n mono">${i + 1}</span>${mark("step:done", { compact: true })}<span class="stp-t">${esc(c.result)}</span><span class="stp-time muted">${c.ms}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${K.facts([["Tool", mono(c.tool)]], "tight")}<p class="muted">Asked with</p>${K.pre(JSON.stringify(JSON.parse(c.args), null, 2))}<p class="muted">Answer</p>${K.pre(JSON.stringify(JSON.parse(c.raw), null, 2))}</div></details></li>`;
const calls = (openFirst = false) =>
  `<ol class="stps">${r.calls.map((c, i) => callRow(c, i, openFirst && i === 3)).join("")}</ol>`;
const hyps = `<ul class="hyps3">${r.hypotheses.map((h) => `<li>${h.state === "leading" ? mark("step:needs", { label: "leading" }) : mark("plan:rejected", { label: "ruled out" })}<div><p class="strong">${esc(h.text)}</p><p class="muted">${esc(h.why)}</p></div></li>`).join("")}</ul>`;
const about = K.facts([
  ["Agent", `${actor(["agent", r.agent])} <span class="muted">· runtime of kind hermes</span>`],
  ["Kind", "Investigation"],
  ["Asked by", `${actor(["operator", r.startedBy])} <span class="muted">· ${r.started}</span>`],
  ["About", mono("photos")],
  [
    "Runbook loaded",
    `${inert("A service is slow")} <span class="muted">· ${mono(r.runbook.path)}</span>`,
  ],
  [
    "What its key allows",
    "Read inventory, checks, metrics and logs. Propose plans. It cannot approve or run them.",
  ],
  ["Run id", mono(r.id)],
]);
const MEM = {
  title: "Raise the memory of vm-example-02",
  sentence: "Raises the VM's memory from 4 GB to 8 GB. The VM restarts once.",
  facts: [
    [
      "Memory",
      `<span class="strong">4 GB to 8 GB</span> <span class="muted">· the node has 22 GB free</span>`,
    ],
    ["On", `${mono("vm-example-02")} <span class="muted">· runs photos and media-server</span>`],
    ["Touches", "Restarts the VM: about 1 min of downtime"],
  ],
  moreLabel: "2 more facts",
  more: "Takes about 2 min. A snapshot is taken first, so going back is one plan away.",
  steps: 3,
};
const runCrumbs = crumbs([to("automation", "Automation"), `<span aria-current="page">Run</span>`]);
const runHead = (m, sentence, facts) =>
  `<header class="brief"><div class="brief-top"><h1>${RUN_T}</h1>${m}</div><p class="brief-s">${sentence}</p>${K.facts(facts, "tight")}</header>`;
const rtabs = (openFirst) => [
  ["did", `What it did ${n(r.calls.length)}`, calls(openFirst)],
  ["hyp", `What it thinks ${n(r.hypotheses.length)}`, hyps],
  ["about", "About this run", about],
];
const runWaiting = view(
  "run",
  { here: "plan", tree: false, nav: "agents", title: "A run that waits for you, proposed" },
  `${note("The whole run page. On top is a brief: what was asked, where it stands, in one sentence, and three facts. The plan the agent proposed is shown right here with its buttons, so you approve it without leaving the run. The tool calls are one line each, in words, with the raw request and answer on click. Hypotheses and details about the run are tabs. Compare with “A run, as it is today”.")}${runCrumbs}${runHead(
    pill("Run", "input-required"),
    "The investigator thinks vm-example-02 is short of memory, and proposes to raise it. It waits for your approval.",
    [
      ["Agent", actor(["agent", r.agent])],
      ["Started", `${r.started} <span class="muted">· by ${F.OPERATOR}</span>`],
      ["Found", "Memory at 97 percent, swapping since 11:50"],
    ],
  )}<section class="waits" aria-label="The plan that waits for you"><h2>${icon("Hand")}It proposes this plan</h2>${block("review", { plan: MEM })}<p class="muted">When the plan has run, the agent goes on and checks photos again. ${inert("Reply to the agent")} · ${inert("Cancel the run")}</p></section><div class="tabbed">${R.tabs("run", rtabs(false), "did", "Run sections")}${R.panels("run", rtabs(false), "did")}</div>`,
);
const runDone = view(
  "run-done",
  { here: "plan", tree: false, nav: "agents", title: "A finished run, proposed" },
  `${note("The same page once the run has finished. The brief's sentence is now the result, in the agent's words and marked as such. One tool call is opened to show what a click reveals.")}${runCrumbs}${runHead(
    pill("Run", "completed"),
    "photos answers in 180 ms again. The memory of vm-example-02 was the cause; it now has 8 GB and no longer swaps.",
    [
      [
        "Agent",
        `${actor(["agent", r.agent])} <span class="muted">· the sentence above is its own words</span>`,
      ],
      ["Took", "19 min, 7 tool calls"],
      [
        "Changed",
        `${inert(MEM.title)} <span class="muted">· approved by ${F.OPERATOR}, done</span>`,
      ],
    ],
  )}<div class="tabbed">${R.tabs("rund", rtabs(true), "did", "Run sections")}${R.panels("rund", rtabs(true), "did")}</div>`,
);

// ---- The run page, as it is today -----------------------------------------------------------------------
const tcard = (h, body) =>
  `<section class="card"><header class="card-head"><h2>${h}</h2></header><div class="card-body">${body}</div></section>`;
const runToday = view(
  "run-today",
  { here: "plan", tree: false, nav: "agents", title: "A run, as it is today" },
  `${note("Nothing. This is the run page as built, for comparison: a row of six facts, then a card each for Asked, Hypotheses, the runbook, Proposed plans, and every tool call as its tool id and its arguments, then its result. The plan is a link to another page.", "As built")}<div class="today"><p>${inert("Automation")}</p><h1>Agent run</h1><p class="t-facts">${pill("Run", "input-required")}${actor(["agent", r.agent])}<span class="muted">Runtime: ${r.agent} (hermes)</span><span class="strong">Investigation</span><span class="muted">started ${r.started}</span><span class="muted">${r.calls.length} tool calls</span><button type="button" class="btn sm">Cancel run</button></p>${band("wait", `<p>The run waits for you to review a plan. ${inert("Review the plan")}</p>`)}${tcard("Asked", `<p>${esc(r.goal)}</p><p><span class="muted">Subject</span> ${mono("service:photos")}</p><p class="muted">About ${mono("vm-example-02")}, ${mono("share-example-01")}</p>`)}${tcard("Hypotheses", hyps)}<p class="t-loaded"><span class="strong">Runbook loaded:</span> A service is slow ${mono(r.runbook.path)}</p>${tcard("Proposed plan", `<p>${mark("plan:pending")} ${inert("Open the plan")} ${mono("plan-0042")}</p><p class="muted">The agent can propose a plan. Only you approve it, on the plan page.</p>`)}${tcard(
    "What it did",
    `<ol class="t-calls">${r.calls.map((c, i) => `<li><p><span class="mono muted">${i + 1}</span> ${mono(c.tool)} ${mono(c.args)} <span class="muted">${c.ms}</span> ${mark("step:done")}</p><p>${esc(c.result)}</p><p>${inert("Raw result")}</p></li>`).join("")}</ol>`,
  )}</div>`,
);

export const option = () => ({
  key: "p3",
  title: "Phase 3: Automation",
  home: "automation",
  profiles: R.PROFILES,
  views: [automation, today, runWaiting, runDone, runToday],
});
