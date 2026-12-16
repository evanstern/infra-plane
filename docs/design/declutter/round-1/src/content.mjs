// What all three options draw: one restore-drill plan in four states and one runbook in four
// states. The options differ in layout only, so the pieces here return small blocks of markup
// that each option arranges. Placeholder data only.
import { actor, esc, icon, mono } from "../../../context-engines/round-1/src/kit.mjs";

export { actor, esc, icon, mono };

// ---- State marks -------------------------------------------------------------------------------------
// Shape follows packages/ui/src/lib/states.ts. "approved" and "needs you" are proposed by this round.
const ST = {
  "plan:pending": ["needs approval", "CircleDashed", "action", "solid"],
  "plan:approved": ["approved, not run yet", "Hourglass", "action", "solid"],
  "plan:running": ["running", "HalfCircle", "action", "solid"],
  "plan:done": ["done", "CircleCheck:filled", "ok", "mid"],
  "plan:rejected": ["rejected", "Ban", "neutral", "pale"],
  "proof:passed": ["drill passed", "CircleCheck:filled", "ok", "mid"],
  "step:todo": ["to do", "CircleDashed", "neutral", "pale"],
  "step:running": ["running", "HalfCircle", "action", "solid"],
  "step:done": ["done", "CircleCheck:ring", "ok", "mid"],
  "step:needs": ["needs you", "Hand", "action", "solid"],
  "run:open": ["run open", "HalfCircle", "action", "solid"],
  "run:finished": ["run finished", "CircleCheck:filled", "ok", "mid"],
  "run:none": ["no open run", "CircleDashed", "neutral", "pale"],
};
export function mark(key, opts = {}) {
  const [label, ic, hue, rung] = ST[key];
  const attrs = `data-hue="${hue}" data-rung="${rung}"`;
  const text = opts.label ?? label;
  if (opts.compact)
    return `<span class="pill compact" ${attrs} role="img" aria-label="${esc(text)}" title="${esc(text)}">${icon(ic)}</span>`;
  return `<span class="pill" ${attrs}>${icon(ic)}${esc(text)}</span>`;
}

// ---- Small shared parts ------------------------------------------------------------------------------
export const to = (id, label, cls = "") =>
  `<a href="#${id}"${cls ? ` class="${cls}"` : ""}>${label}</a>`;
export const inert = (label, cls = "") =>
  `<a href="#" data-inert${cls ? ` class="${cls}"` : ""}>${label}</a>`;
export const btn = (label, target, cls = "") =>
  target
    ? `<a class="btn ${cls}" href="#${target}">${label}</a>`
    : `<button type="button" class="btn ${cls}">${label}</button>`;

/** A closed drawer: a title, a short note of what is inside, and the content on click. */
export const drawer = (title, meta, body, opts = {}) =>
  `<details class="dz${opts.cls ? ` ${opts.cls}` : ""}"${opts.open ? " open" : ""}><summary>${icon("chevron", "dz-caret")}<span class="dz-t">${title}</span><span class="dz-m muted">${meta}</span></summary><div class="dz-b">${body}</div></details>`;
/** A fact's fine print, folded into the fact: a file name, an id. */
export const more = (label, body) =>
  `<details class="more"><summary>${label}</summary><span class="more-b">${body}</span></details>`;
export const facts = (rows, cls = "") =>
  `<dl class="brief-facts ${cls}">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
export const pre = (text, cls = "") => `<pre class="out mono ${cls}">${esc(text)}</pre>`;
export const band = (kind, body) => `<div class="band" data-kind="${kind}">${body}</div>`;
export const bar = (pct, label) =>
  `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(label)}"><span style="width:${pct}%"></span></div>`;

// ---- The plan: a restore drill of vm-example-05 ------------------------------------------------------
const VM = "vm-example-05";
const FILE = "vzdump-qemu-105-2026_12_15-23_18_04.vma.zst";
const STORE = "backup-store-01";
export const PLAN = {
  title: `Restore drill: ${VM}`,
  sentence: `Restores last night's backup of ${mono(VM)} into a temporary VM, checks that it boots, records the result and removes the temporary VM.`,
  untouched: `${mono(VM)} itself is not touched.`,
};

const backupFact = `<span class="strong">Tue 15 Dec, 11:18 PM</span> <span class="muted">· 38 GB · the newest</span> ${more("file name", `${mono(FILE)} on ${mono(STORE)}`)}`;
const targetFact = `<span class="strong">Temporary VM 9901</span> <span class="muted">· drill pool, network off</span>`;

export function planFacts(state, cls = "") {
  if (state === "done")
    return facts(
      [
        [
          "Result",
          `<span class="strong">The backup restores and boots.</span> 3 of 3 checks passed.`,
        ],
        ["Backup", backupFact],
        ["Took", "11 min 42 s"],
        ["Left behind", `A restore proof on ${mono(VM)}. Temporary VM 9901 was removed.`],
      ],
      cls,
    );
  return facts(
    [
      ["Backup", backupFact],
      ["Restores into", targetFact],
      ["Touches", `Nothing on ${mono(VM)}`],
      ["Takes", `About 12 min <span class="muted">· the last drill took 11 min</span>`],
      ["Leaves", "A restore proof. The temporary VM is removed at the end."],
    ],
    cls,
  );
}

export const planMeta = {
  review: `Proposed by ${actor(["operator", "operator"])} 2 min ago · expires in 13 min`,
  approved: `Approved by ${actor(["operator", "operator"])} at 11:31 PM · expires in 9 min`,
  running: "Started 11:32 PM · you can leave this page, it keeps running",
  done: "Finished 11:44 PM",
};
export const planMark = {
  review: mark("plan:pending"),
  approved: mark("plan:approved"),
  running: mark("plan:running"),
  done: mark("proof:passed"),
};

/** The buttons of each state. Approve leads to the next screen of the mock-up. */
export function planActions(state) {
  if (state === "review")
    return `<div class="acts">${btn("Approve and run", "running", "primary")}${btn("Approve only", "approved")}${btn("Reject", "", "ghost")}</div>`;
  if (state === "approved")
    return `<div class="acts">${btn("Run now", "running", "primary")}${btn("Withdraw approval", "review", "ghost")}</div>`;
  if (state === "done")
    return `<div class="acts">${btn("See the restore proof", "", "")}${btn("Plan another drill", "review", "ghost")}</div>`;
  return "";
}
export const approvedBand = band(
  "wait",
  `${icon("Hourglass")}<div><p class="strong">Approved. Nothing has run yet.</p><p class="muted">The plan runs when you press Run now. The approval lapses in 9 min.</p></div>`,
);

const LOG_RESTORE = `restore vma archive: zstd -q -d -c ${FILE} | vma extract -v -r /var/tmp/vzdumptmp9901.fifo - /var/tmp/vzdumptmp9901
DEV: dev_id=1 size: 34359738368 devname: drive-scsi0
progress 98% (read 33672527872 bytes, duration 512 sec)
progress 100% (read 34359738368 bytes, duration 529 sec)
total bytes read 34359738368, sparse bytes 12884901888 (37.5%)
TASK OK`;
const LOG_CHECK = `11:41:40  boot: guest agent answered after 38 s
11:41:41  guest-agent: ok, hostname ${VM}
11:41:41  http :8080: waiting for a reply (advisory)`;
const LOG_CHECK_DONE = `11:41:40  boot: guest agent answered after 38 s
11:41:41  guest-agent: ok, hostname ${VM}
11:41:52  http :8080: 200 in 0.4 s (advisory)`;

const kv = (rows) =>
  `<dl class="kvs">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
/** JSON as the app will show it: two-space indents, every brace on its own line. */
const pretty = (json) => JSON.stringify(JSON.parse(json), null, 2);
const rawStep = (json) =>
  drawer("As sent", "the step's raw parameters", pre(pretty(json)), { cls: "sub" });

const STEPS = [
  {
    text: "Restore the backup into temporary VM 9901",
    est: "about 9 min",
    took: "8 min 52 s",
    detail: () =>
      kv([
        ["Backup", `Tue 15 Dec, 11:18 PM, 38 GB`],
        ["File", `${mono(FILE)}`],
        ["From", mono(STORE)],
        ["Into", "VM 9901, pool drill (range 9900 to 9909)"],
        ["Network", "links down, so it cannot reach the real VM's addresses"],
      ]) +
      rawStep(
        `{ "kind": "drill.restore",\n  "backup": { "source": "${STORE}", "id": "backup/${FILE}" },\n  "target": { "vmid": 9901, "pool": "drill", "linkDown": true } }`,
      ),
    log: LOG_RESTORE,
  },
  {
    text: "Start the temporary VM",
    est: "under 1 min",
    took: "14 s",
    detail: () => kv([["VM", "9901"]]) + rawStep(`{ "kind": "drill.start" }`),
  },
  {
    text: "Run 3 checks",
    est: "up to 5 min",
    took: "1 min 6 s",
    detail: () =>
      `<ul class="checks"><li>Boots within 5 min</li><li>The guest agent answers</li><li>The web port answers on 8080 <span class="muted">· advisory, does not fail the drill</span></li></ul>` +
      rawStep(
        `{ "kind": "drill.check", "bootTimeoutSec": 300,\n  "checks": [ { "kind": "boot" }, { "kind": "guest-agent" },\n    { "kind": "http", "port": 8080, "advisory": true } ] }`,
      ),
    log: LOG_CHECK_DONE,
    liveLog: LOG_CHECK,
    liveNote: "2 of 3 checks passed",
  },
  {
    text: "Record the restore proof",
    est: "seconds",
    took: "1 s",
    detail: () =>
      kv([
        ["On", mono(VM)],
        ["Says", "passed or failed, with each check's result"],
      ]) +
      rawStep(
        `{ "kind": "drill.record", "subject": "vm:105",\n  "backupAt": "2026-12-15T23:18:04" }`,
      ),
  },
  {
    text: "Remove the temporary VM and its disks",
    est: "under 1 min",
    took: "9 s",
    note: "Always runs, even when an earlier step fails.",
    detail: () => kv([["VM", "9901"]]) + rawStep(`{ "kind": "drill.teardown" }`),
  },
];
export const STEP_COUNT = STEPS.length;
/** Which step is running on the "running" screen (0-based). */
export const LIVE = 2;

const stepState = (state, i) =>
  state === "done"
    ? "done"
    : state === "running"
      ? i < LIVE
        ? "done"
        : i === LIVE
          ? "running"
          : "todo"
      : "todo";

/** One step as one line. It opens to its detail, and to its output once it has run. */
export function planStep(state, i, opts = {}) {
  const s = STEPS[i];
  const st = stepState(state, i);
  const time = st === "done" ? s.took : st === "running" ? "1 min 2 s so far" : s.est;
  const out =
    st === "done" && s.log
      ? drawer("Output", "the task log", pre(s.log), { cls: "sub" })
      : st === "running"
        ? `<p class="live-note">${esc(s.liveNote)}</p>${pre(s.liveLog, "live")}`
        : "";
  const open = opts.open ?? st === "running";
  return `<li><details class="stp" data-state="${st}"${open ? " open" : ""}><summary><span class="stp-n mono">${i + 1}</span>${mark(`step:${st}`, { compact: true })}<span class="stp-t">${s.text}</span><span class="stp-time muted">${time}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${s.note ? `<p class="muted">${s.note}</p>` : ""}${out}${s.detail()}</div></details></li>`;
}
export const planSteps = (state, opts) =>
  `<ol class="stps">${STEPS.map((_, i) => planStep(state, i, opts)).join("")}</ol>`;

/** Real progress: the step, what the step itself reports, and time. Never a bar without a number. */
export function planProgress() {
  return `<div class="progress"><p class="progress-h"><span class="strong">Step ${LIVE + 1} of ${STEP_COUNT}: running the checks</span><span class="muted">2 of 3 passed · 10 min 8 s in all</span></p>${bar(67, "Checks passed: 2 of 3")}</div>`;
}
export const liveTail = () => pre(LOG_CHECK, "live");
export const stepDots = (state) =>
  `<ol class="dots" aria-label="Steps">${STEPS.map((s, i) => `<li data-state="${stepState(state, i)}" title="${i + 1}. ${esc(s.text)}"><span class="sr-only">${i + 1}. ${esc(s.text)}: ${stepState(state, i)}</span></li>`).join("")}</ol>`;

export const planChecks = () =>
  `<ul class="checks"><li>Boots within 5 min <span class="muted">· logs in through the guest agent</span></li><li>The guest agent answers</li><li>The web port answers on 8080 <span class="muted">· advisory</span></li></ul>`;
export const planRaw = () =>
  `<p class="muted">This is the change as the gate holds it. Approving approves exactly this, version 1.</p>${pre(
    `action   drill.run
subject  vm:105 (${VM})
backup   ${STORE}:backup/${FILE}
target   vmid 9901 · pool drill · links down
checks   boot (300 s) · guest-agent · http :8080 (advisory)
always   drill.teardown removes vmid 9901 and its disks`,
  )}${drawer("As JSON", "5 steps", pre(pretty(`{ "action": "drill.run", "version": 1,\n  "params": { "subject": "vm:105" },\n  "fingerprint": { "backupExists": true, "targetCounter": 1 },\n  "steps": [ "drill.restore", "drill.start", "drill.check", "drill.record", "drill.teardown" ] }`)), { cls: "sub" })}`;
export const planTouches = () =>
  `<ul class="touch"><li>${icon("vm")}<span>${mono(VM)}</span><span class="muted">read only: its backup is copied, the VM is not changed</span></li><li>${icon("vm")}<span class="mono">VM 9901</span><span class="muted">created, started, then removed</span></li><li>${icon("backup")}<span>${mono(STORE)}</span><span class="muted">read only</span></li></ul><p class="muted">The plan is refused at run time if the backup has gone or another drill took VM 9901.</p>`;
export function planHistory(state) {
  const rows = [["11:29 PM", "operator", "proposed the plan from the Backups tab"]];
  if (state !== "review") rows.push(["11:31 PM", "operator", "approved version 1"]);
  if (state === "running" || state === "done")
    rows.push(["11:32 PM", "operator", "started the run"]);
  if (state === "done") rows.push(["11:44 PM", "infra-plane", "recorded the proof: passed"]);
  return `<ul class="hist">${rows.map(([t, who, what]) => `<li><span class="mono muted">${t}</span><span>${who} ${what}</span></li>`).join("")}</ul><p>${inert("Open the full audit trail")}</p>`;
}
/** The closed sections of a plan, the same in every option; an option decides how to hold them. */
export const planSections = (state) => [
  ["checks", "Checks", "3, one advisory", planChecks()],
  ["raw", "Exactly what will run", "the raw change", planRaw()],
  ["touches", "What it touches", "nothing existing is changed", planTouches()],
  [
    "history",
    "History",
    ((n) => `${n} ${n === 1 ? "entry" : "entries"}`)(planHistory(state).split("<li>").length - 1),
    planHistory(state),
  ],
];

// ---- The runbook: reclaim Docker disk space on vm-example-03 -----------------------------------------
const HOST = "vm-example-03";
export const RB = {
  title: "Reclaim Docker disk space",
  target: HOST,
  sub: `For ${mono(HOST)} · 4 steps: 2 read, 2 run a command`,
  intro:
    "Use when a VM's Docker disk is above 80%. It looks first, then removes images that no container uses. Stop if step 2 shows that volumes, not images, hold the space.",
};
const DF = `TYPE            TOTAL     ACTIVE    SIZE      RECLAIMABLE
Images          41        12        31.4GB    22.9GB (72%)
Containers      14        12        310MB     12MB (3%)
Local Volumes   9         8         9.8GB     0B (0%)
Build Cache     0         0         0B        0B`;
const PRUNE = `Deleted Images:
untagged: registry.example.internal/app@sha256:4c1f…
deleted: sha256:9b0e…
(27 more lines)

Total reclaimed space: 11.2GB`;
const PRUNE_CMD = `docker image prune -af --filter "until=168h"`;

export const RB_STEPS = [
  {
    kind: "read",
    text: "Look up the disk use",
    short: "Disk use",
    note: "Reads the VM's disk metrics. Nothing changes.",
    result: `<span class="mono">/var/lib/docker</span> is 86% full (43 of 50 GB)`,
    took: "0.3 s",
  },
  {
    kind: "command",
    text: "See what holds the space",
    short: "What holds it",
    note: "Check what is using the space before removing anything.",
    cmd: "docker system df",
    result: "Images hold 31.4 GB, of which 22.9 GB can be reclaimed",
    out: DF,
    took: "0.8 s",
  },
  {
    kind: "command",
    text: "Remove images no container uses",
    short: "Remove images",
    note: "Removes only images older than a week that no container uses. Volumes and running containers are left alone.",
    cmd: PRUNE_CMD,
    result: "11.2 GB reclaimed",
    out: PRUNE,
    took: "6.4 s",
  },
  {
    kind: "read",
    text: "Look up the disk use again",
    short: "Disk use again",
    note: "Confirms the result.",
    result: `<span class="mono">/var/lib/docker</span> is 64% full (32 of 50 GB)`,
    took: "0.3 s",
  },
];
/** For each runbook screen: how many steps are done, and which one waits (0-based, or null). */
export const RB_AT = {
  runbook: { done: 0, wait: null, run: "none" },
  "rb-change": { done: 1, wait: 1, run: "open" },
  "rb-output": { done: 2, wait: 2, run: "open" },
  "rb-done": { done: 4, wait: null, run: "finished" },
};
export const rbStepState = (screen, i) => {
  const at = RB_AT[screen];
  return i < at.done ? "done" : at.wait === i ? "needs" : "todo";
};
export const rbNext = { "rb-change": "rb-output", "rb-output": "rb-done" };
export const effectTag = (s) =>
  s.kind === "command"
    ? `<span class="fxt" data-kind="command">${icon("Hand")}needs your approval</span>`
    : `<span class="fxt">reads</span>`;

/** A command step waiting on the operator: the plan, in the step. No second page. */
export function rbApproval(screen, i) {
  const s = RB_STEPS[i];
  return `<div class="inplan"><p class="inplan-h">${mark("step:needs")}<span class="strong">Run this command on ${mono(HOST)}?</span></p>${pre(s.cmd, "cmdtext")}${facts(
    [
      [
        "Runs as",
        `${mono("runbook")} on ${mono(HOST)} <span class="muted">· stops after 30 s</span>`,
      ],
      [
        "Changes",
        i === 2 ? "Deletes unused images. They can be pulled again." : "Nothing. It only lists.",
      ],
    ],
    "tight",
  )}<div class="acts">${btn("Approve and run", rbNext[screen], "primary")}${btn("Skip this step", "", "ghost")}${more("plan details", `Plan ${mono("pl-example-0412")}, version 1, action ${mono("host.command")}. ${inert("Open the plan page")}`)}</div></div>`;
}
export const rbOutput = (i, open = false) => {
  const s = RB_STEPS[i];
  return s.out
    ? `<details class="dz sub"${open ? " open" : ""}><summary>${icon("chevron", "dz-caret")}<span class="dz-t">Output</span><span class="dz-m muted">exit code 0 · ${s.took}</span></summary><div class="dz-b">${pre(s.out)}</div></details>`
    : "";
};
export function rbStatus(screen) {
  const at = RB_AT[screen];
  if (at.run === "none")
    return { mark: mark("run:none"), text: "Last run 3 Dec, finished", sub: "" };
  if (at.run === "finished")
    return {
      mark: mark("run:finished"),
      text: "4 of 4 steps done",
      sub: "Docker disk went from 86% to 64%. Started 11:02 PM, took 4 min.",
    };
  return {
    mark: mark("run:open"),
    text: `Step ${at.wait + 1} of 4 is waiting for you`,
    sub: "Started 11:02 PM · steps that only read ran on their own",
  };
}
/** How a run starts: reads run on their own; the operator chooses how commands are approved (Q4). */
export const rbStart = () =>
  `<div class="start"><p class="strong">This run reads twice on its own and stops at 2 commands for your approval.</p><fieldset class="start-choice"><legend class="sr-only">How to approve the commands</legend><label><input type="radio" name="how" checked> Ask me at each command</label><label><input type="radio" name="how"> Show me both commands now and approve once</label></fieldset><div class="acts">${btn("Start the run", "rb-change", "primary")}</div></div>`;
export const rbDoneBand = band(
  "ok",
  `${icon("CircleCheck:filled")}<div><p class="strong">Run finished. Docker disk went from 86% to 64%.</p><p class="muted">11.2 GB reclaimed on ${mono(HOST)}. Both commands are in the audit trail.</p></div>`,
);
