// Phase 7, round 1: the incident page. Drawn twice, whole: as proposed and as it is today.
import { view } from "../../../../context-engines/round-1/src/frame.mjs";
import { crumbs, pill } from "../../../../context-engines/round-1/src/kit.mjs";
import * as F from "../../../../product/confirmed/src/fixture.mjs";
import { block } from "../../../phase-2/round-1/src/option.mjs";
import { b, note, tbl } from "../../../phase-4/round-1/src/option.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mono, inert, actor } = K;
const n = (v) => `<span class="n mono">${v}</span>`;
const TITLE = "photos is slow for everyone";
const EVENTS = [
  [
    "12:02",
    ["operator", F.OPERATOR],
    "Declared the incident from the alert “photos response time”.",
  ],
  ["12:03", ["operator", F.OPERATOR], "Acknowledged."],
  ["12:04", ["operator", F.OPERATOR], "Started an investigation."],
  [
    "12:11",
    ["agent", "agent-investigator"],
    "Found vm-example-02 at 97 percent memory, swapping since 11:50.",
  ],
  [
    "12:12",
    ["agent", "agent-investigator"],
    "Proposed a plan: raise the memory of vm-example-02 to 8 GB.",
  ],
  ["12:14", ["operator", F.OPERATOR], "Note: family noticed around noon, uploads still work."],
];
const EVIDENCE = [
  ["photos response time p95 is 2.4 s; it was 0.4 s yesterday", "checks", "40 s"],
  ["vm-example-02 memory at 97 percent, swap in use since 11:50", "hypervisor", "1 min"],
  ["share-example-01 read latency 4 ms", "storage", "2 min"],
];
const MEM = {
  title: "Raise the memory of vm-example-02",
  sentence: "Raises the VM's memory from 4 GB to 8 GB. The VM restarts once.",
  facts: [
    [
      "Memory",
      `<span class="strong">4 GB to 8 GB</span> <span class="muted">· the node has 22 GB free</span>`,
    ],
    ["Touches", "Restarts the VM: about 1 min of downtime"],
  ],
  moreLabel: "3 more facts",
  more: "Takes about 2 min. A snapshot is taken first. photos and media-server restart with the VM.",
  steps: 3,
};
const evTable = tbl(
  "Evidence",
  ["Fact", "Source", "Age"],
  EVIDENCE.map(([f, s, a]) => [f, mono(s), `<span class="muted">${a}</span>`]),
);
const tlOf = (events) =>
  `<ol class="inc-tl">${events.map(([t, who, what]) => `<li><span class="mono muted">${t}</span><span>${actor(who)}</span><span>${what}</span></li>`).join("")}</ol>`;
const tl = tlOf(EVENTS);
const page = crumbs([inert("Inbox"), `<span aria-current="page">Incident</span>`]);

// ---- As it is today ---------------------------------------------------------------------------------------
const today = view(
  "incident-today",
  { here: "plan", tree: false, nav: "inbox", title: "Incident page, as it is today" },
  `${note("Nothing. This is the incident page as built, for comparison: one long page of stacked sections (Evidence with its members, Timeline, Notes with its form, Plans with its buttons and form, and Postmortem once resolved), with a linked plan shown as its id.", "As built")}${page}<div class="today"><h1>${TITLE}</h1><p class="t-facts">${pill("Incident", "open")}<span>Severity <span class="strong">2</span></span>${inert("service:photos", "mono")}${inert("vm:102", "mono")}</p><p class="muted">Declared today 12:02 by ${actor(["operator", F.OPERATOR])}, acknowledged today 12:03 by ${actor(["operator", F.OPERATOR])}</p><div class="acts tight">${b("Resolve", "primary")}</div><section class="t-sec"><h2>Evidence</h2>${evTable}<h3>Members</h3><ul class="t-list"><li>${inert("alert: photos response time")} ${b("Remove", "sm")}</li><li>${inert("run: Investigate “photos is slow”")} ${b("Remove", "sm")}</li></ul></section><section class="t-sec"><h2>Timeline</h2>${tlOf(EVENTS.slice(0, 5))}</section><section class="t-sec"><h2>Notes</h2><ul class="t-list"><li><span class="muted">12:14 ${F.OPERATOR}</span> family noticed around noon, uploads still work.</li></ul><div class="t-form"><label>Add a note<textarea rows="2"></textarea></label><p>${b("Add note")}</p></div></section><section class="t-sec"><h2>Plans</h2><ul class="t-list"><li>${inert("plan-0042", "mono")}</li></ul><div class="acts tight">${b("Open a reboot plan for vm:102")}</div><div class="t-form"><label>Link an existing plan<input type="text" placeholder="plan id"></label><p>${b("Link plan")}</p></div></section></div>`,
);

// ---- Proposed ---------------------------------------------------------------------------------------------
const tabs = [
  [
    "happened",
    `What happened ${n(EVENTS.length)}`,
    `${tl}<form class="inc-note" aria-label="Add a note"><input type="text" placeholder="Add a note to the timeline" aria-label="Note"><button type="button" class="btn">Add note</button></form><p class="more-row muted">Notes are entries of the timeline, in order with everything else.</p>`,
  ],
  [
    "evidence",
    `Evidence ${n(EVIDENCE.length)}`,
    `${evTable}<p class="more-row muted">Built from: ${inert("the alert “photos response time”")} and ${inert("the investigation")}. ${inert("Change what belongs to this incident")}</p>`,
  ],
  [
    "plans",
    `Plans ${n(1)}`,
    `<p class="muted">The plan above is the only one linked. Finished plans are listed here.</p><div class="acts">${b("Propose a reboot of vm-example-02")}${b("Link an existing plan")}</div>`,
  ],
  ["post", "Postmortem", `<p class="muted">Opens for writing when the incident is resolved.</p>`],
];
const incident = view(
  "incident",
  { here: "plan", tree: false, nav: "inbox", title: "Incident page, proposed" },
  `${note("The whole incident page. On top is a brief: what is wrong, where it stands in one sentence, and what it touches. The plan that would fix it is shown here with its buttons, as on the run page. The stacked sections become tabs, opening on What happened. Notes join the timeline, so there is one account of the incident in order. Compare with “Incident page, as it is today”.")}${page}<header class="brief"><div class="brief-top"><h1>${TITLE}</h1>${pill("Incident", "open")}</div><p class="brief-s">Acknowledged 12 minutes ago. The investigation points at memory on vm-example-02, and a plan to raise it waits for your approval.</p>${K.facts(
    [
      [
        "Touches",
        `<span class="inc-ents">${inert("photos", "mono")}${inert("vm-example-02", "mono")}</span>`,
      ],
      ["Since", `Today 12:02 <span class="muted">· declared by ${F.OPERATOR}, severity 2</span>`],
      ["Now", "photos answers in 2.4 s; it was 0.4 s yesterday"],
    ],
    "tight",
  )}<div class="acts">${b("Resolve")}</div></header><section class="waits" aria-label="The plan that waits for you"><h2>${icon("Hand")}A fix waits for you</h2>${block("review", { plan: MEM })}</section><div class="tabbed">${R.tabs("inc", tabs, "happened", "Incident sections")}${R.panels("inc", tabs, "happened")}</div>`,
);

export const option = () => ({
  key: "p7",
  title: "Phase 7: the incident page",
  home: "incident",
  profiles: R.PROFILES,
  views: [incident, today],
});
