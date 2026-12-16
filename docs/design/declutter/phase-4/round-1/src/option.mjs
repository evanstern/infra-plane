// Phase 4, round 1: an Estate entity page, drawn on the VM page. Its Overview and its Backups tab
// are each drawn twice, whole and with the estate tree: as proposed and as it is today.
import { tree, treeBar, view } from "../../../../context-engines/round-1/src/frame.mjs";
import { flag, pill } from "../../../../context-engines/round-1/src/kit.mjs";
import * as F from "../../../../product/confirmed/src/fixture.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mark, mono, btn, more, inert, to, esc } = K;
const VM = "vm-example-02";
const NODE = F.NODE.name;
const BACKUP_FILE = "vzdump-qemu-102-2026_12_15-23_00_04.vma.zst";
const note = (t, label = "What changes here") =>
  `<p class="mock-note"><span>${label}</span> ${t}</p>`;
const cur = (l) => `<span aria-current="page">${l}</span>`;
const bar = () => treeBar([inert("Estate"), inert(NODE), cur(VM)]);
const tbl = (label, head, rows) =>
  `<div class="tbl-wrap"><table class="tbl" aria-label="${label}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const tcard = (h, body) =>
  `<section class="card"><header class="card-head"><h2>${h}</h2></header><div class="card-body">${body}</div></section>`;
const b = (l, cls = "") => `<button type="button" class="btn ${cls}">${l}</button>`;
const menu = (label, items) =>
  `<details class="menu row-menu"><summary class="btn">${label}${icon("chevronDown")}</summary><div class="menu-pop"><ul>${items.map((i) => `<li><a href="#" data-inert>${i}</a></li>`).join("")}</ul></div></details>`;

// ---- Entity tabs: links between this round's screens ----------------------------------------------------
const etabs = (list, sel) =>
  `<div class="tabs etabs" role="tablist" aria-label="${VM}">${list
    .map(([k, label, href, extra = ""]) =>
      href
        ? `<a role="tab" href="#${href}" aria-selected="${k === sel}">${label}${extra}</a>`
        : `<a role="tab" href="#" data-inert aria-selected="false">${label}${extra}</a>`,
    )
    .join("")}</div>`;
const TODAY_TABS = (sel) =>
  etabs(
    [
      ["overview", "Overview", "vm-today"],
      ["snapshots", "Snapshots"],
      ["resources", "Resources"],
      ["health", "Health"],
      ["changes", "Changes"],
      ["logs", "Logs"],
      ["docs", "Docs"],
      ["backups", "Backups", "vm-backups-today"],
    ],
    sel,
  );
const NEW_TABS = (sel) =>
  `<div class="etabs-row">${etabs(
    [
      ["overview", "Overview", "vm"],
      ["backups", "Backups", "vm-backups"],
      ["snapshots", "Snapshots"],
      ["changes", "Changes"],
      ["health", "Health", null, `<span class="tab-dot" title="1 thing needs attention"></span>`],
    ],
    sel,
  )}${menu("More", ["Resources", "Logs", "Docs"])}</div>`;

// ---- As it is today ---------------------------------------------------------------------------------------
const todayHead = `<header class="t-ehead"><div><h1>${VM}</h1><p class="t-facts"><span class="mono muted">VMID 102</span>${pill("VM", "running")}<span class="pill-plain">${icon("check")}unlocked</span></p></div><div class="acts tight">${b("Explain this VM")}${b("Console")}${b("Start", "is-off")}${b("Shut down")}${b("Reboot")}${b("Back up")}</div></header>`;
const stacksToday = tbl(
  "Stacks",
  ["Name", "Host", "Workloads", "Flag"],
  [
    [inert("photos", "mono"), mono(VM), "2 of 2 running", "-"],
    [inert("media-server", "mono"), mono(VM), "1 of 1 running", flag(["Plan", "pending"])],
  ],
);
const chart = `<svg class="cap-chart" viewBox="0 0 600 120" role="img" aria-label="Disk use over 30 days, rising from 31 GB to 38 GB of 64 GB"><line x1="0" y1="12" x2="600" y2="12" class="cap-max"/><polyline class="cap-line" points="0,78 100,76 200,73 300,71 400,68 500,66 600,64"/><polyline class="cap-fore" points="600,64 600,64"/></svg>`;
const vmToday = view(
  "vm-today",
  { here: "plan", title: "VM overview, as it is today" },
  `${note("Nothing. This is the VM page as built, for comparison: six buttons in the head, eight tabs, a State card that repeats the head, the disk chart, a “Check this VM” card and the stacks table.", "As built")}${bar()}<div class="today">${todayHead}${TODAY_TABS("overview")}${tcard(
    "State",
    `<dl class="t-dl"><dt>State</dt><dd>running</dd><dt>Lock</dt><dd>none</dd><dt>CPU</dt><dd>12% of 4 cores</dd><dt>Memory</dt><dd>3.9 GB / 4.0 GB</dd><dt>Disk</dt><dd>64 GB</dd><dt>Uptime</dt><dd>12 d 4 h</dd></dl>`,
  )}${tcard("Disk use", `${chart}<p class="muted">38 GB of 64 GB used. At this rate it is full in about 5 months.</p>`)}${tcard("Check this VM", `<p class="muted">An agent reads what it needs and, if a change is needed, proposes a plan for you to approve.</p><p>${b("Check this VM")}</p>`)}${tcard("Stacks", stacksToday)}</div>`,
);

const jobs = `<ul class="t-jobs"><li>${mono("backup-0a1b2c3d-4e5f")} every day at 23:00<span class="muted">to backup-store-01, keeps 7 daily and 4 weekly</span></li></ul>`;
const BACKUPS = [
  ["Tue 15 Dec, 11:18 PM", "38.2 GB", "ok", "verified", null],
  ["Mon 14 Dec, 11:17 PM", "38.1 GB", "ok", "verified", null],
  ["Sun 13 Dec, 11:17 PM", "38.1 GB", "ok", "verified", ["passed", "Sun 13 Dec, 2:10 PM"]],
  ["Sat 12 Dec, 11:16 PM", "37.9 GB", "ok", "verified", null],
  ["Fri 11 Dec, 11:16 PM", "37.9 GB", "ok", "not checked", null],
];
const proofForm = `<div class="t-form"><label>Backup restored<select><option>${BACKUP_FILE}</option></select></label><label>When the restore ran<input type="text" value="2026-12-16 00:40"></label><label>Restored to<input type="text" placeholder="for example a temporary VM"></label><label>What you checked<textarea rows="2"></textarea></label><fieldset><legend>Outcome</legend><label><input type="radio" name="o" checked> Passed</label><label><input type="radio" name="o"> Failed</label></fieldset><label>Evidence<textarea rows="2"></textarea></label><p>${b("Record restore proof", "primary")}</p></div>`;
const backupsToday = view(
  "vm-backups-today",
  { here: "plan", title: "VM backups tab, as it is today" },
  `${note("Nothing. This is the Backups tab as built, for comparison: the schedule as a job id, two tables of six columns that name a backup by its source, the form to record a proof always open, then the drills section with its checks.", "As built")}${bar()}<div class="today">${todayHead}${TODAY_TABS("backups")}<p class="t-head"><span class="mono muted">vm:102</span>${b("Back up now", "primary")}</p>${tcard("Schedule", jobs)}${tcard(
    "Recent backups",
    tbl(
      "Recent backups",
      ["Taken", "Source", "Outcome", "Size", "Source check", "Restore proof"],
      BACKUPS.map(([at, size, out, chk, proof]) => [
        at,
        mono("backup-store-01"),
        out,
        size,
        chk,
        proof ? `${mark("proof:passed", { label: "passed" })}` : "-",
      ]),
    ),
  )}${tcard(
    "Restore proofs",
    tbl(
      "Restore proofs",
      ["Restored", "Outcome", "Backup", "Restored to", "Checks", "By"],
      [
        [
          "Sun 13 Dec, 2:10 PM",
          mark("proof:passed", { label: "passed" }),
          mono("vzdump-qemu-102-2026_12_13-23_00_04.vma.zst"),
          "VM 9901",
          "boot: passed<br>guest agent: passed<br>http photos: passed",
          "drill",
        ],
      ],
    ),
  )}${tcard("Record restore proof", proofForm)}<div class="t-head"><h2 class="t-h">Drills</h2>${b("Plan a drill", "primary")}</div><p>${mark("proof:passed", { label: "passed" })} <span class="muted">ran 3 days ago</span> ${inert("Open the drill plan")}</p><ul class="t-list"><li>${mono("boot")}: passed</li><li>${mono("guest-agent")}: passed</li><li>${mono("http-photos")}: passed</li></ul><h3 class="t-h3">Checks</h3><ul class="t-list"><li>Boot and guest agent</li><li>File ${mono("/srv/photos/config.yml")} with its checksum</li><li>HTTP 200 from photos on port 2342</li></ul></div>`,
);

// ---- Proposed ---------------------------------------------------------------------------------------------
const meter = (pct, warn = false) =>
  `<span class="meter${warn ? " warn" : ""}" aria-hidden="true"><span style="width:${pct}%"></span></span>`;
const head = (sentence) =>
  `<header class="brief e-brief"><div class="brief-top"><span class="eh-kind">${icon("vm")}</span><h1 class="mono">${VM}</h1>${pill("VM", "running")}<span class="grow"></span><div class="acts tight">${b("Console")}${menu("Actions", ["Shut down", "Reboot", "Back up now", "Check this VM", "Explain this VM"])}</div></div><p class="brief-s">${sentence}</p>${K.facts(
    [
      ["CPU", `${meter(12)}12% <span class="muted">of 4 cores</span>`],
      [
        "Memory",
        `${meter(97, true)}<span class="strong">97%</span> <span class="muted">of 4 GB · swapping since 11:50</span>`,
      ],
      ["Disk", `${meter(59)}38 of 64 GB <span class="muted">· full in about 5 months</span>`],
    ],
    "tight",
  )}<p class="pb-more">${more("More about this VM", `VMID 102 on ${NODE}. Up for 12 days 4 hours. Not locked.`)}</p></header>`;
const needs = `<section class="needs" aria-label="Needs you"><h2>${icon("Hand")}Needs you</h2><ul><li>${pill("Run", "input-required")}<span>An investigation found this VM short of memory and proposes to raise it. ${inert("Review the plan")}</span></li><li>${flag(["Plan", "pending"])}<span>A plan to deploy <span class="mono">media-server</span> 1.43.0 waits for your approval. ${inert("Review the plan")}</span></li></ul></section>`;
const row = (m, title, sub, end) =>
  `<li><a href="#" data-inert class="prow e-row">${m}<span class="prow-t"><span class="it-t mono">${title}</span><span class="muted it-s">${sub}</span></span><span class="muted prow-when">${end}</span></a></li>`;
const vm = view(
  "vm",
  { here: "plan", title: "VM overview, proposed" },
  `${note("The whole VM page, with the estate tree as it is. The head becomes a brief: the state, one sentence, and CPU, memory and disk as three lines, so the State card goes. Six buttons become Console and an Actions menu. A short list says what needs you on this VM. Eight tabs become the five most used, with a dot only where something needs attention, and the rest under More. The disk chart opens from the disk line. Compare with “VM overview, as it is today”.")}${bar()}${head(`Running on ${NODE} for 12 days. Backed up last night; the last restore drill passed 3 days ago.`)}${needs}${NEW_TABS("overview")}<div class="tab-body"><h2 class="sec-h">What runs here</h2><ul class="plist">${row(mark("step:done", { label: "running" }), "photos", "2 of 2 containers running", "")}${row(mark("step:done", { label: "running" }), "media-server", "1 of 1 containers running", flag(["Plan", "pending"]))}</ul><h2 class="sec-h">Disk</h2><details class="stp solo"><summary><span class="stp-t">38 of 64 GB used <span class="muted">· grew 7 GB in 30 days</span></span><span class="stp-time muted">Show the chart</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${chart}</div></details></div>`,
);

const bRow = ([at, size, , chk, proof], i) =>
  `<li><details class="stp" data-state="done"${i === 2 ? " open" : ""}><summary>${mark("step:done", { compact: true })}<span class="stp-t"><span class="strong">${at}</span> <span class="muted">· ${size}</span></span>${proof ? mark("proof:passed", { label: "restore proved" }) : chk === "not checked" ? `<span class="muted stp-time">not checked by its store</span>` : ""}${icon("chevron", "dz-caret")}</summary><div class="stp-b">${K.facts(
    [
      [
        "Stored in",
        `${mono("backup-store-01")} <span class="muted">· checked by the store: ${chk}</span>`,
      ],
      ["File", mono(BACKUP_FILE.replace("12_15", `12_${15 - i}`))],
      ...(proof
        ? [
            [
              "Restore proof",
              `<span class="strong">Passed</span> <span class="muted">· ${proof[1]}, by a drill, into temporary VM 9901</span>`,
            ],
            ["Checks", "Boots; guest agent answers; photos answers on HTTP"],
          ]
        : [
            [
              "Restore proof",
              `<span class="muted">None for this backup.</span> ${inert("Run a restore drill from it")}`,
            ],
          ]),
    ],
    "tight",
  )}</div></details></li>`;
const vmBackups = view(
  "vm-backups",
  { here: "plan", title: "VM backups tab, proposed" },
  `${note("The Backups tab of the same page. On top, one sentence answers the three questions: is it backed up, when was the last one, has a restore been proved. Two buttons. Then one list: a backup is its time and size, and opens to where it is stored, its file name and its restore proof, so the two six-column tables become one list. Recording a proof by hand, the drill's checks and the schedule's details open on click. Compare with “VM backups tab, as it is today”.")}${bar()}${head(`Running on ${NODE} for 12 days. Backed up last night; the last restore drill passed 3 days ago.`)}${NEW_TABS("backups")}<div class="tab-body"><div class="b-brief"><p class="brief-s">Backed up every night at 11:00 PM. The last backup is from <span class="strong">last night, 38 GB</span>. A restore was last proved <span class="strong">3 days ago</span>.</p><div class="acts">${b("Run a restore drill", "primary")}${b("Back up now")}</div></div><h2 class="sec-h">Backups <span class="muted">· newest first, 7 daily and 4 weekly are kept</span></h2><ol class="stps">${BACKUPS.map(bRow).join("")}</ol><p class="more-row">${inert("Show older backups")}</p><ul class="foot-more"><li>${more("What a drill checks", "It restores the backup into a temporary VM with its network off, then checks that it boots, that the guest agent answers, that /srv/photos/config.yml matches its checksum, and that photos answers on HTTP. The temporary VM is removed at the end.")}</li><li>${more("The schedule", `Job ${esc("backup-0a1b2c3d-4e5f")}: every day at 11:00 PM, to backup-store-01. Keeps 7 daily and 4 weekly.`)}</li><li>${inert("Record a restore you did by hand")}</li></ul></div>`,
);

export { b, chart, cur, etabs, menu, meter, note, tbl, tcard };

export const option = () => ({
  key: "p4",
  title: "Phase 4: an Estate page (VM)",
  home: "vm",
  profiles: R.PROFILES,
  treeHtml: tree("vm"),
  views: [vm, vmToday, vmBackups, backupsToday],
});
