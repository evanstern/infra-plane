// Phase 6, round 1: the Settings page. Drawn twice, whole: as proposed and as it is today.
import { view } from "../../../../context-engines/round-1/src/frame.mjs";
import { b, note, tbl, tcard } from "../../../phase-4/round-1/src/option.mjs";
import * as K from "../../../round-1/src/content.mjs";
import * as R from "../../../round-1/src/options.mjs";

const { icon, mark, mono, inert } = K;
const n = (v) => `<span class="n mono">${v}</span>`;
const ok = (l) => mark("step:done", { label: l });
const bad = (l) => mark("plan:rejected", { label: l });

// ---- As it is today: one page, seventeen cards -----------------------------------------------------------
const HOSTS = [
  ["vm-example-01", "vm-example-01.example.internal", "ok"],
  ["vm-example-02", "vm-example-02.example.internal", "ok"],
  ["vm-example-03", "vm-example-03.example.internal", "runbook account: permission denied"],
];
const short = (title, cols) =>
  `<section class="t-short"><h2>${title}</h2><p class="muted">${cols}</p></section>`;
const today = view(
  "settings-today",
  { here: "plan", tree: false, nav: "", title: "Settings, as it is today" },
  `${note("Nothing. This is the Settings page as built, for comparison: seventeen cards stacked on one page, each with its tables and forms open. The first three are drawn in full. The other fourteen are drawn short, as a title and what the card holds, to keep this drawing readable; on the real page each is a full card.", "As built")}<div class="today"><h1>Settings</h1>${tcard("Appearance", `<p class="strong">Theme</p><p class="t-radio"><label><input type="radio" name="th" checked> System</label><label><input type="radio" name="th"> Light</label><label><input type="radio" name="th"> Dark</label></p><p class="strong">Assistant panel</p><p class="t-radio"><label><input type="radio" name="am" checked> Docked</label><label><input type="radio" name="am"> Overlay</label></p>`)}${tcard(
    "People and access",
    `${tbl(
      "People",
      ["Who", "Role", "Scope"],
      [
        ["demo-operator", "owner", "everything"],
        ["demo-family", "viewer", "household status page"],
      ],
    )}<div class="t-form"><label>Check access<input type="text" placeholder="who"></label><p>${b("Check access")}</p></div>`,
  )}${tcard(
    "Host access",
    `${tbl(
      "Host access",
      [
        "Entity",
        "Address",
        "Hygiene account",
        "Patch account",
        "Drill account",
        "Runbook account",
        "Status",
        "",
      ],
      HOSTS.map(([e, a, st]) => [
        mono(e),
        mono(a),
        mono("ip-hygiene"),
        mono("ip-patch"),
        mono("ip-drill"),
        mono("ip-runbook"),
        st,
        `<span class="acts tight">${b("Test", "sm")}${b("Edit", "sm")}${b("Remove", "sm")}</span>`,
      ]),
    )}<p>${b("Add host", "primary")}</p>`,
  )}${[
    [
      "Credentials",
      "Two tables: targets with their adapter and root secret; issued credentials with expiry and state",
    ],
    ["Skipped disks", "A table of VM, disk, reason and state, and the form to add one"],
    [
      "MCP servers",
      "Each server with a table of its tools, their policy and whether the assistant is offered them; the form to add one",
    ],
    ["Notifications", "Three tables: notifiers, routes and templates"],
    [
      "Expiry windows",
      "A table of kinds with a warning window each, Save windows and Clear overrides",
    ],
    ["Discovery and source of truth", "Which source is authoritative for each kind of entity"],
    ["Agent runtimes", "The runtimes, their keys, and the form to add one"],
    ["Adapter plugins", "A table of plugin, where it is reached, what uses it and its version"],
    ["Context engines", "A link to the engines' own page"],
    [
      "Models",
      "Two tables: providers with their address and key; roles with their provider and model. The forms to add and edit",
    ],
    [
      "Wikis",
      "A table of name, label, origin, notes, version and problems, and the form to add one",
    ],
    ["Audit export", "Where the audit trail is exported, and its form"],
    ["Answer quality", "Three tables: evaluation sets, runs and the cases of the last run"],
    [
      "Realm",
      "Two tables: sections of the realm file with their source; variables with their values",
    ],
  ]
    .map(([t, c]) => short(t, c))
    .join("")}</div>`,
);

// ---- Proposed: five groups as tabs, a section as one line -----------------------------------------------
const row = (title, state, end, body = "", open = false) =>
  `<li><details class="stp"${open ? " open" : ""}><summary><span class="set-t">${title}</span><span class="set-s muted">${state}</span><span class="set-end">${end}</span>${icon("chevron", "dz-caret")}</summary><div class="stp-b">${body || `<p class="muted">Opens to this section's tables and forms, as built.</p>`}</div></details></li>`;
const rows = (list) => `<ul class="plist set-rows">${list.join("")}</ul>`;
const hostBody = `<ul class="plist host-rows">${HOSTS.map(
  ([e, , st]) =>
    `<li class="host-row"><span class="mono strong">${e}</span><span class="muted">${st === "ok" ? "All four accounts sign in" : "The runbook account is refused: permission denied"}</span>${st === "ok" ? ok("passes") : bad("1 of 4 fails")}<span class="acts tight">${b("Test", "sm")}${b("Edit", "sm")}</span></li>`,
).join(
  "",
)}</ul><div class="acts">${b("Add host")}${b("Test all")}</div><p class="muted">A host's address, its four accounts and Remove are in Edit.</p>`;
const groups = [
  [
    "general",
    "General",
    rows([
      row("Appearance", "Theme follows the system. The assistant is docked.", ""),
      row("Realm", "example.internal, read from the realm file. 6 sections, 4 variables.", ""),
    ]),
  ],
  [
    "access",
    `Access ${n(1)}`,
    rows([
      row("People", "2 people: 1 owner, 1 viewer.", ""),
      row(
        "Host access",
        "3 hosts. 1 has an account that cannot sign in.",
        bad("1 fails"),
        hostBody,
        true,
      ),
      row("Credentials", "2 targets, 5 issued. The next one expires in 23 days.", ""),
      row("Agent keys", "3 keys in use, none revoked this month.", ""),
      row("Agent runtimes", "1 runtime, reachable.", ok("ok")),
    ]),
  ],
  [
    "sources",
    "Sources",
    rows([
      row("Source of truth", "The hypervisor for VMs, the runtime hosts for stacks.", ""),
      row("Skipped disks", "1 disk is left out of backups.", ""),
      row("Wikis", "2 wikis, no problems.", ok("ok")),
      row("Context engines", "4 engines on 2 adapters.", inert("Open the engines")),
      row("Adapter plugins", "3 plugins, all reached.", ok("ok")),
      row("MCP servers", "1 server, 6 of its 9 tools offered to the assistant.", ""),
    ]),
  ],
  [
    "assistant",
    "Assistant",
    rows([
      row(
        "Models",
        "1 provider. Answers and tool calling use one model, the judge another.",
        ok("ok"),
      ),
      row("Answer quality", "Last run Mon 14 Dec: 46 of 50 cases passed.", ""),
    ]),
  ],
  [
    "alerts",
    "Alerts and audit",
    rows([
      row("Notifications", "2 notifiers, 3 routes. Last delivery 2 h ago.", ok("ok")),
      row("Expiry windows", "Warn 30 days ahead for certificates, 14 for keys.", ""),
      row("Audit export", "Not set up.", ""),
    ]),
  ],
];
const settings = view(
  "settings",
  { here: "plan", tree: false, nav: "", title: "Settings, proposed" },
  `${note("The whole Settings page. Seventeen stacked cards become five tabs: General, Access, Sources, Assistant, Alerts and audit. In a tab, a section is one line that says where it stands in words, with a mark only when something is wrong, and opens to its tables and forms. Host access is opened to show a section's inside: a host is one line with a clear pass or fail, and its address and accounts are in Edit. Agent keys sit here under Access. Compare with “Settings, as it is today”.")}<header class="rep-head"><h1>Settings</h1><p class="brief-s">Everything is in order except <span class="strong">one host account that cannot sign in</span>.</p></header><div class="tabbed">${R.tabs("set", groups, "access", "Settings groups")}${R.panels("set", groups, "access")}</div>`,
);

export const option = () => ({
  key: "p6",
  title: "Phase 6: Settings",
  home: "settings",
  profiles: R.PROFILES,
  views: [settings, today],
});
