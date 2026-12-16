// Phase 5, round 1: a report page, drawn on the Backups report. Drawn twice, whole and with the
// estate tree: as proposed and as it is today.
import { tree, treeBar, view } from "../../../../context-engines/round-1/src/frame.mjs";
import { flag, pill } from "../../../../context-engines/round-1/src/kit.mjs";
import { cur, note, tbl, tcard } from "../../../phase-4/round-1/src/option.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mark, mono, more, inert } = K;
const n = (v) => `<span class="n mono">${v}</span>`;
const bar = () => treeBar([inert("Estate"), inert("Reports"), cur("Backups")]);
// kind, name, last backup, size, source check, schedule, flag, proof, problem (words) or null
const SUBJECTS = [
  [
    "vm",
    "vm-example-04",
    "9 days ago",
    "21.4 GB",
    "verified",
    "daily 23:00",
    ["Backup flag", "no-backup"],
    "passed 40 d ago",
    "No backup in 9 days. The nightly job has failed since 7 Dec.",
  ],
  [
    "service",
    "wiki",
    "last night",
    "1.2 GB",
    "failed",
    "daily 02:00",
    ["Backup flag", "verification-failed"],
    "never",
    "Last night's backup failed its store's check, and a restore was never proved.",
  ],
  [
    "service",
    "monitoring",
    "last night",
    "0.8 GB",
    "verified",
    "daily 02:10",
    ["Backup flag", "proof-stale", "194 d"],
    "passed 194 d ago",
    "Its restore was last proved 194 days ago.",
  ],
  [
    "vm",
    "vm-example-01",
    "last night",
    "12.0 GB",
    "verified",
    "daily 23:00",
    null,
    "passed 6 d ago",
    null,
  ],
  [
    "vm",
    "vm-example-02",
    "last night",
    "38.2 GB",
    "verified",
    "daily 23:00",
    null,
    "passed 3 d ago",
    null,
  ],
  [
    "vm",
    "vm-example-03",
    "last night",
    "44.7 GB",
    "verified",
    "daily 23:00",
    null,
    "passed 6 d ago",
    null,
  ],
  [
    "vm",
    "vm-example-05",
    "last night",
    "9.3 GB",
    "verified",
    "daily 23:00",
    null,
    "passed today",
    null,
  ],
  [
    "service",
    "photos",
    "last night",
    "212 GB",
    "verified",
    "daily 02:20",
    null,
    "passed 12 d ago",
    null,
  ],
  [
    "service",
    "home-automation",
    "last night",
    "0.3 GB",
    "not checked",
    "daily 02:30",
    null,
    "passed 20 d ago",
    null,
  ],
];
const needs = SUBJECTS.filter((s) => s[8]);

// ---- As it is today ---------------------------------------------------------------------------------------
const today = view(
  "report-today",
  { here: "plan", title: "Backups report, as it is today" },
  `${note("Nothing. This is the Backups report as built, for comparison: the sources line, then one table of every subject in eight columns, with the ones that need attention found by reading the Flags column.", "As built")}${bar()}<div class="today"><h1>Backups</h1><p class="t-facts"><span class="muted">Sources:</span>${mono("backup-store-01")}${pill("Node", "online")}${mono("backup-store-02")}${pill("Node", "online")}<span class="muted">read 2 min ago</span></p>${tcard(
    `Subjects <span class="muted" style="font-weight:400">${SUBJECTS.length} total, ${needs.length} flagged</span>`,
    tbl(
      "Subjects",
      [
        "Subject",
        "Kind",
        "Last backup",
        "Source check",
        "Size",
        "Schedule",
        "Flags",
        "Restore proof",
      ],
      SUBJECTS.map(([kind, name, last, size, chk, sched, f, proof]) => [
        inert(name, "mono"),
        kind,
        last,
        chk,
        size,
        sched,
        f ? flag(f) : "-",
        proof,
      ]),
    ),
  )}</div>`,
);

// ---- Proposed ---------------------------------------------------------------------------------------------
const row = ([kind, name, last, size, , , , proof, problem]) =>
  `<li><a href="#" data-inert class="prow rrow">${icon(kind === "vm" ? "vm" : "service")}<span class="prow-t"><span class="it-t mono">${name}</span>${problem ? `<span class="it-s warn-t">${problem}</span>` : ""}</span><span class="muted rr-last">Backed up ${last} · ${size}</span><span class="rr-proof">${proof === "never" ? `<span class="muted">restore never proved</span>` : proof.includes("194") ? `<span class="muted">restore ${proof}</span>` : mark("proof:passed", { label: `restore ${proof}` })}</span></a></li>`;
const list = (rows) => `<ul class="plist">${rows.map(row).join("")}</ul>`;
const rtabs = [
  [
    "needs",
    `Needs you ${n(needs.length)}`,
    `${list(needs)}<p class="more-row muted">A row opens the subject's Backups tab, where its backups, proofs and drill are.</p>`,
  ],
  ["all", `All ${n(SUBJECTS.length)}`, list(SUBJECTS)],
];
const report = view(
  "report",
  { here: "plan", title: "Backups report, proposed" },
  `${note("The whole Backups report. One sentence on top gives the count that matters. The table becomes two tabs, and the page opens on the subjects that need you, each saying what is wrong in words. A row is the subject, its last backup and its restore proof; the store's check, the schedule and the kind column are on the subject's own Backups tab, one click away. The sources line shows only when a source is down. Compare with “Backups report, as it is today”.")}${bar()}<header class="rep-head"><h1>Backups</h1><p class="brief-s"><span class="strong">6 of 9</span> are backed up with a restore proved in the last 90 days. <span class="strong">3 need you.</span></p><p class="pb-more">${more("Read 2 min ago from 2 sources", "backup-store-01 and backup-store-02, both reachable. Schedules are read from the sources.")}</p></header><div class="tabbed">${R.tabs("rep", rtabs, "needs", "Subjects")}${R.panels("rep", rtabs, "needs")}</div>`,
);

export const option = () => ({
  key: "p5",
  title: "Phase 5: a report (Backups)",
  home: "report",
  profiles: R.PROFILES,
  treeHtml: tree("report"),
  views: [report, today],
});
