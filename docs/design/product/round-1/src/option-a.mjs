// Option A, Console: a persistent sidebar of sections grouped by domain; home is an Overview of
// one summary panel per domain.
import * as F from "./fixture.mjs";
import { actor, crumbs, ent, flag, go, icon, inert, pageHead, pill } from "./parts.mjs";
import {
  askScreen,
  backupsSummary,
  backupsTable,
  photosPage,
  planCard,
  runBody,
  timelineBody,
} from "./screens.mjs";
import { hoverCard, page, screen, skip, themeToggle, wordmark } from "./shell.mjs";

// [label, icon, screen it opens in the mock-up or null, count of items that need the operator]
const GROUPS = [
  [null, [["Overview", "overview", "home"]]],
  [
    "Estate",
    [
      ["Hosts and VMs", "host"],
      ["Stacks and containers", "stack"],
      ["Services", "service", "service"],
      ["Storage", "share"],
      ["Map", "map"],
    ],
  ],
  [
    "Reliability",
    [
      ["Backups", "backup", "backups", 2],
      ["Health", "Activity"],
      ["Expiry", "Hourglass", null, 1],
      ["Hygiene", "hygiene"],
    ],
  ],
  [
    "Changes",
    [
      ["Plans", "plan", "approve", 2],
      ["Deploys", "deploy"],
      ["Drift", "GitCompare", null, 1],
      ["Updates", "ArrowUpCircle", null, 1],
      ["Timeline", "timeline", "timeline"],
    ],
  ],
  [
    "Incidents",
    [
      ["Alerts", "bell", null, 1],
      ["Incidents", "Siren", null, 1],
    ],
  ],
  [
    "Knowledge",
    [
      ["Ask", "ask", "ask"],
      ["Conversations", "conversations"],
      ["Documents", "doc"],
    ],
  ],
  [
    "Agents",
    [
      ["Runs", "run", "run", 1],
      ["Schedules", "schedule"],
      ["Runbooks", "runbook"],
      ["Keys", "key"],
    ],
  ],
];
const ADMIN = [
  ["Audit", "audit"],
  ["Policy", "policy"],
  ["Secrets", "secret"],
  ["Settings", "settings"],
];

function navItem([label, ic, target, count]) {
  const inner = `${icon(ic)}<span class="side-label">${label}</span>${count ? `<span class="count" aria-label="${count} need you">${count}</span>` : ""}`;
  return `<li>${target ? `<a href="?screen=${target}" data-go="${target}" data-nav="${target}" title="${label}">${inner}</a>` : `<a href="#" data-inert title="${label}">${inner}</a>`}</li>`;
}

function sidebar() {
  const groups = GROUPS.map(([name, items]) => {
    const id = name ? `sg-${name.toLowerCase()}` : "";
    return `<div class="side-group"${name ? ` role="group" aria-labelledby="${id}"` : ""}>${name ? `<h2 id="${id}">${name}</h2>` : ""}<ul>${items.map(navItem).join("")}</ul></div>`;
  }).join("");
  return `<nav class="side" id="side" aria-label="Sections"><div class="side-head">${wordmark}<button type="button" class="btn icon ghost side-close" data-action="toggle-side" aria-label="Close the menu">${icon("close")}</button></div><div class="side-scroll">${groups}<div class="side-group admin" role="group" aria-labelledby="sg-admin"><h2 id="sg-admin">Admin</h2><ul>${ADMIN.map(navItem).join("")}</ul></div></div></nav>`;
}

// ---- Overview: one panel per domain ---------------------------------------------------------------

const item = (id) => F.INBOX.find((i) => i.id === id);
function ovItem(id, target) {
  const i = item(id);
  const body = `${flag(i.pill)}<span class="ov-title">${i.title}</span><span class="muted ov-since">${i.since} ${i.sinceLabel}</span>`;
  return `<li>${target ? go(target, body, { cls: "ov-item" }) : inert(body, "ov-item")}</li>`;
}
function panel(title, link, stats, items, more = "", cls = "") {
  const id = `ov-${title.toLowerCase()}`;
  return `<section class="card ov-panel${cls ? ` ${cls}` : ""}" aria-labelledby="${id}"><header class="card-head"><h2 id="${id}">${title}</h2><span class="grow"></span>${link}</header><div class="ov-stats">${stats}</div><ul class="ov-items">${items.join("")}</ul>${more ? `<p class="ov-more muted">${more}</p>` : ""}</section>`;
}

function overview() {
  const vms = F.VMS.map(
    (v) =>
      `<li>${inert(`${icon("vm")}<span class="mono ov-title">${v.name}</span>${pill("VM", v.state)}<span class="muted ov-since">${v.services.join(", ")}</span>`, "ov-item")}</li>`,
  );
  return `${pageHead("Overview", `${F.REALM}. 9 items need you across 4 domains. Now is ${F.NOW}.`)}
<div class="ov-grid">
${panel("Changes", go("approve", "Plans"), `${pill("Plan", "pending", { count: 2 })}${pill("Drift", "drifted", { count: 1 })}${pill("Update", "available", { count: 1 })}`, [ovItem("plan", "approve"), ovItem("drift"), ovItem("update", "approve")], `1 more pending plan, from an agent run. ${go("timeline", "Timeline")}`)}
${panel("Incidents", inert("Incidents"), `${pill("Incident", "open", { count: 1 })}${pill("Check", "flapping", { count: 1 })}`, [ovItem("incident"), `<li>${inert(`${pill("Check", "flapping")}<span class="ov-title">wiki restarted twice since 13:47</span><span class="muted ov-since">in the incident</span>`, "ov-item")}</li>`], "No other alert is firing.")}
${panel("Reliability", go("backups", "Backups"), `${pill("Backup", "failed", { count: 1 })}${pill("Backup", "missing", { count: 1 })}${pill("Expiry", "expiring", { count: 1 })}${pill("Proof age", "overdue", { count: 1 })}${pill("Backup", "verified", { count: 4 })}`, [ovItem("backup-failed", "backups"), ovItem("backup-missing", "backups"), ovItem("cert")], `1 more: restore proof of photos overdue. ${go("backups", "Open Backups")}`)}
${panel("Agents", go("run", "Runs"), `${pill("Run", "input-required", { count: 1 })}${pill("Run", "completed", { count: 3 })}`, [ovItem("run", "run")], "3 schedules. Next: nightly backup check at 02:00.")}
${panel("Estate", go("service", "Services"), `${pill("Node", "online", { count: 1 })}${pill("VM", "running", { count: 3 })}${pill("VM", "stopped", { count: 1 })}<span class="muted">7 services, 1 share</span>`, vms, "", "wide")}
</div>`;
}

const svcActions = [
  `<button type="button" class="btn">Restart</button>`,
  `<button type="button" class="btn">Deploy</button>`,
  go("ask", `${icon("ask")}Ask about photos`, { cls: "btn" }),
];

export function renderA() {
  const screens = [
    screen("home", page(overview())),
    screen(
      "service",
      page(
        `${crumbs(["Estate", inert("Services"), `<span aria-current="page">photos</span>`])}${photosPage(svcActions)}`,
      ),
    ),
    screen(
      "backups",
      page(
        `${crumbs(["Reliability", `<span aria-current="page">Backups</span>`])}${pageHead("Backups", "Every service: last run, verify status, size and restore proof.")}${backupsSummary()}${backupsTable()}`,
      ),
    ),
    screen(
      "approve",
      page(
        `${crumbs(["Changes", inert("Plans"), `<span aria-current="page">plan-0041</span>`])}${pageHead(F.PLAN.title, "A plan waits for your approval. Nothing runs until you approve and apply it.")}${planCard()}`,
      ),
    ),
    screen(
      "timeline",
      page(
        `${crumbs(["Changes", `<span aria-current="page">Timeline</span>`])}${pageHead("Timeline", "What changed, who or what changed it, in one list.")}${timelineBody()}`,
      ),
    ),
    screen(
      "run",
      page(
        `${crumbs(["Agents", inert("Runs"), `<span aria-current="page">run-0117</span>`])}${runBody()}`,
      ),
    ),
    screen("ask", askScreen(), "fill"),
  ].join("\n");
  return `<div class="app a-app" data-side="closed">${skip}
${sidebar()}
<div class="scrim side-scrim" data-action="toggle-side" hidden></div>
<div class="a-body">
<header class="topbar" role="banner"><button type="button" class="btn icon ghost side-toggle" data-action="toggle-side" aria-expanded="false" aria-controls="side" aria-label="Menu">${icon("menu")}</button><span class="realm">${icon("realm")}<span class="mono">${F.REALM}</span></span><span class="grow"></span>${themeToggle}<span class="app-user">${actor(["operator", F.OPERATOR])}</span><button type="button" class="btn signout">Sign out</button></header>
<main id="main" tabindex="-1">
${screens}
</main>
</div>${hoverCard}</div>`;
}
