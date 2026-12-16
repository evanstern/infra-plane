// Phase 4, round 2: the stack page in the shape round 1 settled on the VM. Drawn twice, whole and
// with the estate tree: as proposed and as it is today.
import { tree, treeBar, view } from "../../../../context-engines/round-1/src/frame.mjs";
import * as F from "../../../../product/confirmed/src/fixture.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";
import { b, cur, etabs, menu, note, tbl, tcard } from "../../round-1/src/option.mjs";

const { icon, mark, mono, more, inert } = K;
const VM = "vm-example-02";
const STACK = "photos";
const bar = () => treeBar([inert("Estate"), inert(F.NODE.name), inert(VM), cur(STACK)]);
const WORKLOADS = [
  ["photos-server", "registry.example.internal/photos:3.1.2", "running", "healthy", "9 d 2 h", 0],
  ["photos-db", "registry.example.internal/postgres:16.4", "running", "healthy", "9 d 2 h", 0],
];
const VOLUMES = [
  ["photos_originals", "local", "photos-server"],
  ["photos_db", "local", "photos-db"],
];

// ---- As it is today ---------------------------------------------------------------------------------------
const today = view(
  "stack-today",
  { here: "plan", title: "Stack page, as it is today" },
  `${note("Nothing. This is the stack page as built, for comparison: the Reconcile card first, then Workloads as six columns with buttons on every row, then a table each for Volumes and Networks.", "As built")}${bar()}<div class="today"><header class="t-ehead"><div><h1>${STACK}</h1><p class="t-facts"><span class="mono muted">on ${VM}</span></p></div><div class="acts tight">${b("Explain this stack")}${b("Deploy")}</div></header>${etabs(
    [
      ["overview", "Overview", "stack-today"],
      ["health", "Health"],
      ["changes", "Changes"],
      ["dependencies", "Dependencies"],
      ["secrets", "Secrets"],
      ["logs", "Logs"],
    ],
    "overview",
  )}${tcard("Reconcile", `<p><label class="t-switch"><input type="checkbox" checked> Propose a deploy plan when a check finds this stack drifted</label></p><p class="muted">The plan waits in the Inbox; nothing is applied until an operator approves it.</p>`)}${tcard(
    "Workloads",
    tbl(
      "Workloads",
      ["Name", "Image", "State", "Health", "Uptime", "Restarts", ""],
      WORKLOADS.map(([n, img, st, h, up, r]) => [
        mono(n),
        mono(img),
        st,
        h,
        up,
        String(r),
        `<span class="acts tight">${b("Restart", "sm")}${b("Stop", "sm")}</span>`,
      ]),
    ),
  )}${tcard(
    "Volumes",
    tbl(
      "Volumes",
      ["Name", "Driver", "Mounted by"],
      VOLUMES.map(([n, d, m]) => [mono(n), d, mono(m)]),
    ),
  )}${tcard("Networks", tbl("Networks", ["Name", "Driver", "Joined by"], [[mono("photos_default"), "bridge", `${mono("photos-server")}, ${mono("photos-db")}`]]))}</div>`,
);

// ---- Proposed ---------------------------------------------------------------------------------------------
const head = `<header class="brief e-brief"><div class="brief-top"><span class="eh-kind">${icon("stack")}</span><h1 class="mono">${STACK}</h1>${mark("step:done", { label: "running" })}<span class="grow"></span><div class="acts tight">${b("Deploy")}${menu("Actions", ["Restart all", "Stop all", "Explain this stack"])}</div></div><p class="brief-s">Both containers are running on ${VM}. Last deployed 9 days ago, and in step with its repository.</p>${K.facts(
  [
    [
      "Containers",
      `<span class="strong">2 of 2 running</span> <span class="muted">· no restarts in 9 days</span>`,
    ],
    ["Version", `photos 3.1.2 <span class="muted">· no update found</span>`],
    ["Last deploy", `Mon 7 Dec, 2:14 PM <span class="muted">· by ${F.OPERATOR}, succeeded</span>`],
  ],
  "tight",
)}</header>`;
const tabs = `<div class="etabs-row">${etabs(
  [
    ["overview", "Overview", "stack"],
    ["changes", "Changes"],
    ["health", "Health"],
    ["logs", "Logs"],
  ],
  "overview",
)}${menu("More", ["Dependencies", "Secrets"])}</div>`;
const wRow = ([n, img, , h, up, r], i) =>
  `<li><details class="stp" data-state="done"${i === 0 ? " open" : ""}><summary>${mark("step:done", { compact: true })}<span class="stp-t"><span class="strong mono">${n}</span> <span class="muted">· running, ${h}</span></span><span class="stp-time muted">up ${up}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${K.facts(
    [
      ["Image", mono(img)],
      ["Restarts", `${r} <span class="muted">since it started</span>`],
      ["Storage", mono(VOLUMES[i][0])],
    ],
    "tight",
  )}<div class="acts">${b("Restart")}${b("Stop")}${inert("See its logs")}</div></div></details></li>`;
const line = (title, sub, body, cta) =>
  `<details class="stp solo"><summary><span class="stp-t">${title} <span class="muted">· ${sub}</span></span><span class="stp-time muted">${cta}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${body}</div></details>`;
const stack = view(
  "stack",
  { here: "plan", title: "Stack page, proposed" },
  `${note("The whole stack page, in the shape you confirmed for the VM. The head is a brief with Deploy and an Actions menu. Six tabs become four and More. A container is one line that opens to its image, restarts and its Restart and Stop buttons, so the six-column table goes. Volumes and networks fold into one line. The Reconcile card becomes one line that says whether it is on. Compare with “Stack page, as it is today”.")}${bar()}${head}${tabs}<div class="tab-body"><h2 class="sec-h">Containers</h2><ol class="stps">${WORKLOADS.map(wRow).join("")}</ol><h2 class="sec-h">Storage and networks</h2>${line(
    "2 volumes, 1 network",
    "all in use",
    K.facts(
      [
        ...VOLUMES.map(([n, d, m]) => [
          "Volume",
          `${mono(n)} <span class="muted">· ${d}, mounted by ${m}</span>`,
        ]),
        [
          "Network",
          `${mono("photos_default")} <span class="muted">· bridge, joined by both</span>`,
        ],
      ],
      "tight",
    ),
    "Show them",
  )}<h2 class="sec-h">When it drifts</h2>${line(
    "A deploy plan is proposed for you",
    "on",
    `<p>When a check finds this stack differs from its repository, a deploy plan is proposed and waits in the Inbox. Nothing is applied until you approve it.</p><div class="acts">${b("Turn this off")}</div>`,
    "Change",
  )}<p class="pb-more">${more("More about this stack", `Runs on ${VM}, read 40 s ago. Defined in the repository at stacks/photos.`)}</p></div>`,
);

export const option = () => ({
  key: "p4r2",
  title: "Phase 4, round 2: the stack page",
  home: "stack",
  profiles: R.PROFILES,
  treeHtml: tree("stack"),
  views: [stack, today],
});
