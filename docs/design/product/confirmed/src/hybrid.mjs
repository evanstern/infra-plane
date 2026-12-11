// The hybrid: round 1's option C (estate tree, entity pages with tabs, coverage matrix, command
// bar) as the base, option B's inbox as the queue, and the assistant as a right-side panel.
import { assistantButton, chartSvg, panel } from "./assistant.mjs";
import * as F from "./fixture.mjs";
import {
  actor,
  crumbs,
  diffView,
  ent,
  esc,
  flag,
  go,
  icon,
  inert,
  kbd,
  pageHead,
  pill,
  timelineGroup,
} from "./parts.mjs";
import {
  backupsSources,
  backupsTable,
  photosHeader,
  photosSections,
  planCard,
  runBody,
  timelineBody,
} from "./screens.mjs";
import { hoverCard, page, screen, skip, themeToggle, wordmark } from "./shell.mjs";
import { findState } from "./states.mjs";

const RANK = F.INBOX.map((i) => `${i.pill[0]}:${i.pill[1]}`);
const rank = (f) => {
  const i = RANK.indexOf(`${f[0]}:${f[1]}`);
  return i === -1 ? 99 : i;
};
const byRank = (flags) => [...flags].sort((a, b) => rank(a) - rank(b));

/** Fix 6: a count is plain text beside its label; the accessible name says what is counted. */
const counted = (label, count, what) =>
  count
    ? `<span aria-hidden="true">${label} <span class="n mono" data-count="${label.toLowerCase()}">${count}</span></span><span class="sr-only">${label}, <span data-count="${label.toLowerCase()}">${count}</span> ${what}</span>`
    : `<span>${label}</span>`;

const askBtn = (label, cls = "btn") =>
  `<button type="button" class="${cls}" data-action="open-panel">${icon("sparkles")}${label}</button>`;

// ---- Top bar ---------------------------------------------------------------------------------------

const NAV = [
  ["Inbox", "inbox", "bell", F.INBOX.length, "items need you"],
  ["Estate", "coverage", "realm"],
  ["Plans", "plan", "plan", 2, "plans wait for approval"],
  ["Timeline", "timeline", "timeline"],
  ["Agents", "run", "run", 1, "run waits for you"],
];
const NAV_SCREENS = {
  inbox: "inbox",
  coverage: "coverage service backups",
  plan: "plan",
  timeline: "timeline",
  run: "run",
};

const navLink = ([label, target, ic, count, what]) =>
  `<a href="#${target}" data-go="${target}" data-nav="${NAV_SCREENS[target]}" data-navkey="${target}">${icon(ic)}<span class="nav-l">${counted(label, count, what)}</span></a>`;

/**
 * The top bar links. Under 1280 px they collapse before the Assistant button is squeezed: the
 * Inbox link stays, because it is the landing page and carries the count, and the other four move
 * into one menu button that shows the current page when it is one of them. Under 700 px the links
 * are the tab bar at the bottom, as before.
 */
const nav = () =>
  `<nav class="b-nav h-nav" aria-label="Main">${NAV.map(navLink).join("")}<details class="menu nav-menu"><summary>${icon("menu")}<span id="nav-menu-cur">More</span><span class="sr-only">: Estate, Plans, Timeline, Agents</span>${icon("chevronDown")}</summary><div class="menu-pop"><ul>${NAV.slice(
    1,
  )
    .map((n) => `<li>${navLink(n)}</li>`)
    .join("")}</ul></div></details></nav>`;

const userMenu = `<details class="menu"><summary aria-label="Account and admin: ${F.OPERATOR}">${actor(["operator", F.OPERATOR])}${icon("chevronDown")}</summary><div class="menu-pop"><p class="menu-h">Admin</p><ul>${["Audit", "Policy", "Secrets", "Agent keys", "Settings"].map((l) => `<li>${inert(l)}</li>`).join("")}</ul><hr><ul><li>${inert("Sign out")}</li></ul></div></details>`;

// ---- Estate tree -----------------------------------------------------------------------------------

function treeFlags(flags, name) {
  if (!flags.length) return "";
  const [top, ...rest] = byRank(flags);
  return `<span class="tree-flags">${flag(top, { compact: true, name })}${rest.length ? `<span class="mono tree-more" aria-label="and ${rest.length} more">+${rest.length}</span>` : ""}</span>`;
}

function treeRow({ kind, name, depth, link, flags = [], state = "", children = "" }) {
  const toggle = children
    ? `<button type="button" class="tree-toggle" data-action="tree-toggle" aria-expanded="true" aria-label="Collapse ${name}">${icon("chevronDown")}</button>`
    : `<span class="tree-toggle" aria-hidden="true"></span>`;
  const label = `${icon(kind)}<span class="mono tree-name">${name}</span>`;
  const attrs = `class="tree-link" title="${name}"`;
  return `<li><div class="tree-row" style="--depth:${depth}">${toggle}${link ? link(label, attrs) : `<a href="#" data-inert ${attrs}>${label}</a>`}${state}${treeFlags(flags, name)}</div>${children ? `<ul>${children}</ul>` : ""}</li>`;
}

function tree() {
  const vms = F.VMS.map((v) => {
    const kids = v.services
      .map((s) =>
        treeRow({
          kind: "stack",
          name: s,
          depth: 3,
          flags: F.SERVICES[s].flags,
          link:
            s === "photos"
              ? (l, a) => `<a href="#service" data-go="service" data-nav="service" ${a}>${l}</a>`
              : null,
        }),
      )
      .join("");
    return treeRow({
      kind: "vm",
      name: v.name,
      depth: 2,
      flags: [
        ...v.services.flatMap((s) => F.SERVICES[s].flags),
        ...(v.name === "vm-example-03" ? [["Incident", "open"]] : []),
      ].filter((f, i, a) => a.findIndex((x) => x[0] === f[0] && x[1] === f[1]) === i),
      state: v.state === "stopped" ? pill("VM", "stopped", { compact: true, name: v.name }) : "",
      children: kids,
    });
  }).join("");
  const share = treeRow({ kind: "share", name: "share-example-01", depth: 2 });
  const node = treeRow({ kind: "host", name: F.NODE.name, depth: 1, children: vms + share });
  const realm = treeRow({
    kind: "realm",
    name: F.REALM,
    depth: 0,
    link: (l, a) =>
      `<a href="#coverage" data-go="coverage" data-nav="coverage backups" ${a}>${l}</a>`,
    children: node,
  });
  return `<nav class="tree" id="tree" aria-label="Estate tree"><div class="tree-head"><h2>Estate</h2><button type="button" class="btn icon ghost tree-close" data-action="toggle-tree" aria-label="Close the estate tree">${icon("close")}</button></div><ul class="tree-list">${realm}</ul><p class="tree-note muted">A flag is the entity's top inbox item; the number counts the rest.</p></nav>`;
}

// ---- Inbox -----------------------------------------------------------------------------------------

function inboxItem(i, tag = "") {
  const n = F.INBOX.indexOf(i) + 1;
  return `<li data-inbox="${i.id}"><a class="inbox-item" href="#inbox-${i.id}" data-go="inbox" data-item="${i.id}"><span class="ii-rank mono" aria-hidden="true">${n}</span><span class="ii-body"><span class="ii-top">${flag(i.pill)}<span class="ii-since muted">${i.since} ${i.sinceLabel}</span></span><span class="ii-title">${esc(i.title)}</span><span class="ii-meta"><span class="mono muted">${i.entity}</span>${tag ? `<span class="ii-tag">${tag}</span>` : ""}<span class="ii-action">${i.action}${icon("chevron")}</span></span></span></a></li>`;
}

const groupHead = (id, label, count, note = "") =>
  `<h2 id="${id}"><span>${label} <span class="n mono" aria-hidden="true"${id.endsWith("-later") ? ' data-count="later"' : ""}>${count}</span><span class="sr-only">, ${count} ${count === 1 ? "item" : "items"}</span></span>${note ? `<span class="ig-note muted">${note}</span>` : ""}</h2>`;

/** Fix 3: rank is carried by three headings with a count, not by order alone. No new hue. */
function inboxRanked() {
  return F.INBOX_GROUPS.map(([k, label]) => {
    const items = F.INBOX.filter((i) => i.group === k);
    return `<section class="inbox-group" data-rank="${k}" aria-labelledby="ig-${k}">${groupHead(`ig-${k}`, label, items.length)}<ol class="inbox-items">${items.map((i) => inboxItem(i)).join("")}</ol>${k === "later" ? `<p class="snoozed-note muted">${icon("Clock")}1 item snoozed until Monday 09:00.</p>` : ""}</section>`;
  }).join("");
}

/**
 * The view the assistant's "Group related items" produces. The rank headings stay: a group sits
 * under the heading of its most urgent member and says how many items it holds. A member that
 * ranks lower than its group's heading carries its own rank as a tag.
 */
function inboxGrouped() {
  const rankOf = Object.fromEntries(F.INBOX_GROUPS.map(([k, label], n) => [k, [n, label]]));
  const clusters = F.INBOX_CLUSTERS.map(([name, note]) => {
    const items = F.INBOX.filter((i) => i.cluster === name);
    return {
      name,
      note,
      items,
      top: items.reduce(
        (a, i) => (rankOf[i.group][0] < rankOf[a][0] ? i.group : a),
        items[0].group,
      ),
      first: F.INBOX.indexOf(items[0]),
    };
  }).sort((a, b) => a.first - b.first);
  return F.INBOX_GROUPS.map(([k, label]) => {
    const mine = clusters.filter((c) => c.top === k);
    const count = mine.reduce((n, c) => n + c.items.length, 0);
    const body = mine
      .map((c, n) => {
        const li = c.items
          .map((i) => inboxItem(i, i.group === k ? "" : rankOf[i.group][1]))
          .join("");
        if (c.items.length === 1) return li;
        const id = `icg-${k}-${n}`;
        return `<li class="cluster"><section aria-labelledby="${id}"><h3 id="${id}">${icon("group")}<span class="mono">${c.name}</span><span class="cl-n">${c.items.length} items</span><span class="cl-note muted">${c.note}</span></h3><ol class="inbox-items">${li}</ol></section></li>`;
      })
      .join("");
    return `<section class="inbox-group" data-rank="${k}" aria-labelledby="icr-${k}">${groupHead(`icr-${k}`, label, count, mine.some((c) => c.items.length > 1) ? "a group sits under its most urgent item" : "")}${count ? `<ol class="inbox-items">${body}</ol>` : `<p class="snoozed-note muted" style="display:flex">Nothing ranks here on its own: its items sit in a group above.</p>`}</section>`;
  }).join("");
}

const facts = (rows) =>
  `<table class="tbl compact ev-facts"><thead><tr><th scope="col">Fact</th><th scope="col">Source</th><th scope="col">Age</th></tr></thead><tbody>${rows.map(([f, s, a]) => `<tr><td>${f}</td><td class="mono muted">${s}</td><td class="mono muted">${a}</td></tr>`).join("")}</tbody></table>`;

const reason = (label, id) =>
  `<details class="reason"><summary class="btn">${label}</summary><div class="reason-pop"><label for="${id}">Reason, kept in the audit log</label><input id="${id}" type="text" placeholder="Why this can wait"><button type="button" class="btn">${label}</button></div></details>`;

function evidence(id, { rows, body = "", primary = "", note = "" }) {
  const i = F.INBOX.find((x) => x.id === id);
  const n = F.INBOX.indexOf(i) + 1;
  const group = F.INBOX_GROUPS.find(([k]) => k === i.group)[1];
  return `<article class="evidence" data-evidence="${id}" aria-labelledby="ev-${id}" hidden>
<div class="ev-bar">${go("inbox", `${icon("back")}Inbox`, { cls: "btn ev-back" })}<span class="muted">Item ${n} of ${F.INBOX.length} · ${group}</span></div>
<header class="ev-head">${flag(i.pill)}<h2 id="ev-${id}" tabindex="-1">${esc(i.title)}</h2><p class="muted ev-sub">${ent(i.entity)}<span>${i.since} ${i.sinceLabel}</span></p></header>
<div class="ev-actions" role="group" aria-label="Actions for this item">${primary}${askBtn("Ask about this")}${reason("Snooze", `snooze-${id}`)}${reason("Dismiss", `dismiss-${id}`)}</div>
${note ? `<p class="muted note">${note}</p>` : ""}
<section aria-label="Evidence"><h3 class="ev-h">Evidence</h3>${facts(rows)}</section>
${body}
</article>`;
}

const incident = F.TIMELINE.find((r) => r.incident).incident;
const btn = (l, primary = true) =>
  `<button type="button" class="btn${primary ? " primary" : ""}">${l}</button>`;

function evidences() {
  return [
    evidence("deploy", {
      primary: go("plan", "Review and approve plan-0041", { cls: "btn primary" }),
      rows: [
        [
          `Image media-server 1.43.0 is published; 1.42.1 is running ${pill("Update", "available")}`,
          "registry.example.internal",
          "5 h ago",
        ],
        ["plan-0041 was proposed by agent-updater and expires at 15:05", "plans", "1 h 15 m ago"],
        ["media-server health check is up", "checks", "20 s ago"],
      ],
      note: "One item for one decision: the update is the evidence, the plan is the action. Approval is on the plan page, with the raw change.",
      body: `<section aria-label="Changelog"><h3 class="ev-h">What 1.43.0 changes</h3><ul class="bullets">${F.CHANGELOG.map((c) => `<li>${c}</li>`).join("")}</ul></section><section aria-label="Diff"><h3 class="ev-h">The change, as the plan holds it</h3>${diffView(F.PLAN.diff, "Compose file, deployed against plan")}</section>`,
    }),
    evidence("incident", {
      primary: `${btn("Acknowledge")}${btn("Open a plan: prune wiki logs", false)}`,
      rows: [
        ["Disk on vm-example-03 is at 87 percent; the threshold is 85", "alerts", "20 s ago"],
        ["The alert has fired since 13:40", "alerts", "20 s ago"],
        ["wiki restarted at 13:47 and at 13:58", "docker: vm-example-03", "1 min ago"],
        [
          "wiki container logs hold 11.8 GB; no log cap is set",
          "docker: vm-example-03",
          "1 min ago",
        ],
      ],
      body: `<section aria-label="Disk use"><h3 class="ev-h">Disk use, 7 hours</h3><figure class="ev-chart">${chartSvg()}<figcaption class="muted">Forecast: 95 percent in about 3 hours. Source: hypervisor metrics, 20 s ago.</figcaption></figure></section><section aria-label="Events"><h3 class="ev-h">Events in this incident</h3><div class="card"><ol class="tl-list">${timelineGroup(incident, go("timeline", "Timeline"))}</ol></div></section>`,
    }),
    evidence("failed", {
      primary: btn("Open a plan: back up vm-example-03 now"),
      rows: [
        [
          `The newest backup, 6 hours ago, failed verification: the checksum does not match the manifest ${pill("Verification", "failed")}`,
          "backups: pbs-example-01",
          "2 min ago",
        ],
        [
          `The backup before it is verified ${pill("Verification", "verified")}`,
          "backups: pbs-example-01",
          "1 d 6 h ago",
        ],
        [
          `The newest restore proof passed 82 days ago; the limit is ${F.PROOF_LIMIT} ${pill("Restore proof", "passed")}`,
          "restore proofs",
          "2 min ago",
        ],
      ],
      body: `<p class="ev-more">${go("backups", "Backups: every subject in the estate")}</p>`,
    }),
    evidence("missing", {
      primary: btn("Open a plan to declare it"),
      rows: [
        [
          "Volume wiki-db (2.1 GB) is mounted by container wiki-db",
          "containers: vm-example-03",
          "1 min ago",
        ],
        [
          "No backup source holds a backup of wiki, and wiki is not a declared service",
          "backups: 2 sources",
          "2 min ago",
        ],
        [
          `docs/services/wiki.md says "backed up nightly" ${pill("Marker", "stale-data")}`,
          "docs/services/wiki.md v4",
          "41 d ago",
        ],
      ],
      body: `<p class="ev-more">${go("backups", "Backups: every subject in the estate")}</p>`,
    }),
    evidence("cert", {
      primary: btn("Open a renewal plan"),
      rows: [
        [
          "The certificate for wiki.example.internal expires in 6 days",
          "reverse-proxy: certificates",
          "1 h ago",
        ],
        [
          "Automatic renewal failed 3 days ago: DNS challenge timed out",
          "reverse-proxy: logs",
          "3 d ago",
        ],
        [
          "4 other certificates are valid for more than 30 days",
          "reverse-proxy: certificates",
          "1 h ago",
        ],
      ],
      body: `<p class="ev-more">${inert("Expiry report: every certificate, domain and key")}</p>`,
    }),
    evidence("proof", {
      primary: go("service", "Record a restore proof", { item: "backups", cls: "btn primary" }),
      rows: [
        [
          `The newest passed restore proof of photos is 194 days old; the limit is ${F.PROOF_LIMIT} ${pill("Backup flag", "proof-stale")}`,
          "restore proofs",
          "2 min ago",
        ],
        [
          `The newest backup is verified ${pill("Verification", "verified")}`,
          "backups: archive-example-01",
          "1 d ago",
        ],
        ["The restore runbook is docs/runbooks/restore-photos.md", "documents, v3", "194 d ago"],
      ],
      note: "A proof is recorded by the operator after a restore, on the Backups tab of photos. Scheduled restore drills are a later slice (TASK-40).",
      body: `<p class="ev-more">${go("service", "photos, Backups tab", { item: "backups" })}</p>`,
    }),
    evidence("agent", {
      primary: `${go("run", "Open the run", { cls: "btn primary" })}${go("plan", "Review plan-0042", { cls: "btn" })}`,
      rows: [
        ["The run paused at 14:18 and waits on plan-0042", "agent runs: run-0117", "now"],
        [
          "Leading hypothesis: vm-example-02 is short of memory (97 percent of 4 GB)",
          "run-0117, call 4",
          "8 min ago",
        ],
        ["7 tool calls: 6 read, 1 that makes a plan", "agent runs: run-0117", "now"],
      ],
      note: "plan-0042 is not a second inbox item: an agent's proposed plan belongs to its run and is decided from it.",
    }),
    evidence("drift", {
      primary: `${btn("Open a plan: restore the repo version")}${btn("Keep the host version: open a commit", false)}`,
      rows: [
        [
          "The compose file on vm-example-01 differs from the repo at a1b2c3d by 1 line",
          "drift check",
          "1 h 50 m ago",
        ],
        [
          "The file on the host was modified yesterday at 21:14",
          "vm-example-01: file metadata",
          "1 h 50 m ago",
        ],
        ["No plan or deploy touched reverse-proxy in the last 7 days", "timeline", "now"],
      ],
      body: `<section aria-label="Diff"><h3 class="ev-h">The difference</h3>${diffView(F.DRIFT, "Repo against host")}</section>`,
    }),
  ].join("\n");
}

const report = (name) => (name === "Backups" ? go("backups", name) : inert(name));

const quiet = `<div class="quiet" data-evidence="">
<h2>Nothing selected</h2><p class="muted">Select an item to see its evidence and its action.</p>
<section class="card" aria-labelledby="quiet-h"><header class="card-head"><h2 id="quiet-h">Quiet: checked and not in the inbox</h2><span class="muted card-meta">Each line opens its report</span></header><ul class="rows">
<li>${pill("Verification", "verified", { count: 8 })}<span class="row-main">of 11 backup subjects: newest backup verified. 6 have no flag</span>${report("Backups")}</li>
<li>${pill("Check", "up", { count: 22 })}<span class="row-main">checks up, 0 down, 1 silent (home-automation, stopped)</span>${report("Health")}</li>
<li>${pill("Expiry", "valid", { count: 4 })}<span class="row-main">certificates valid for more than 30 days</span>${report("Expiry")}</li>
<li>${pill("Drift", "in-sync", { count: 5 })}<span class="row-main">of 7 stacks match the repo, 1 unchecked</span>${report("Drift")}</li>
<li>${pill("Update", "current", { count: 5 })}<span class="row-main">of 7 images are current ${pill("Update", "held", { detail: "home-automation at 2.4.0" })}</span>${report("Updates")}</li>
<li>${pill("Coverage", "covered", { count: 5 })}<span class="row-main">of 7 services documented, image-pinned and log-capped</span>${report("Hygiene")}</li>
</ul></section>
<section class="card" aria-labelledby="src-h"><header class="card-head"><h2 id="src-h">Sources reporting</h2><span class="muted card-meta">An inbox is only as good as what feeds it</span></header><ul class="rows">
<li>${pill("Check", "up")}<span class="row-main mono">pve-example-01</span><span class="muted mono row-age">20 s ago</span></li>
<li>${pill("Check", "up")}<span class="row-main">docker on 3 of 4 VMs</span><span class="muted mono row-age">1 min ago</span></li>
<li>${pill("Check", "silent")}<span class="row-main">docker on <span class="mono">vm-example-04</span>: VM stopped</span><span class="muted mono row-age">9 d ago</span></li>
<li>${pill("Check", "up")}<span class="row-main">backup sources: 2 of 2</span><span class="muted mono row-age">2 min ago</span></li>
<li>${pill("Check", "up")}<span class="row-main">alerts</span><span class="muted mono row-age">20 s ago</span></li>
</ul></section>
<p class="muted note">Within a group, oldest first. A pending plan, an open incident or a backup that failed verification cannot wait; drift and updates can.</p>
</div>`;

function inbox() {
  return `<div class="inbox"><div class="inbox-list"><div class="inbox-head"><h1 id="inbox-h">Inbox</h1><p class="muted"><span data-count="inbox">${F.INBOX.length}</span> items need you, one per decision.</p><p class="quiet-line muted">${pill("Check", "up", { count: 22 })} checks quiet, 5 of 6 sources reporting. ${go("coverage", "Coverage and reports")}</p></div>
<div class="group-bar" role="status">${icon("group")}<span><span class="strong">Grouped by related entity</span> <span class="muted">by the assistant</span></span><button type="button" class="btn" data-action="undo-group">${icon("undo")}Undo grouping</button></div>
<div class="inbox-ranked">${inboxRanked()}</div>
<div class="inbox-grouped">${inboxGrouped()}</div>
<p class="inbox-foot muted">Snoozed: <span data-count="snoozed">0</span>. Dismissed this week: 2. ${inert("Show")}</p></div><div class="inbox-detail" aria-live="off">${quiet}${evidences()}</div></div>`;
}

// ---- Coverage matrix -------------------------------------------------------------------------------

const isOk = (c, st) => findState(...F.cellOf(c, st)).hue === "ok";
const RT = F.COVERAGE_COLS.findIndex((c) => c.key === "restore-tested");

function matrix() {
  const cols = F.COVERAGE_COLS;
  const head = cols
    .map((c) => {
      const label = `<span>${c.label.replace("-", "-<wbr>")}</span>`;
      const title = `title="Open the ${c.report} report: ${c.label} across the estate"`;
      return `<th scope="col" class="mx-col" data-col="${c.key}">${c.report === "Backups" ? go("backups", label, { attrs: title }) : `<a href="#" data-inert ${title}>${label}</a>`}</th>`;
    })
    .join("");
  const rows = Object.entries(F.SERVICES)
    .map(([name, s]) => {
      const cells = s.coverage
        .map(
          (st, i) =>
            `<td class="mx-cell" data-col="${cols[i].key}"${isOk(cols[i], st) ? "" : " data-gap"}>${pill(...F.cellOf(cols[i], st), { compact: true, name: `${name}, ${cols[i].label.toLowerCase()}` })}</td>`,
        )
        .join("");
      const flags = s.flags.length
        ? s.flags.map((f) => flag(f)).join("")
        : `<span class="muted">nothing</span>`;
      return `<tr data-rt="${isOk(cols[RT], s.coverage[RT]) ? "ok" : "gap"}"><th scope="row"><span class="cell-main">${ent(name, "stack")}</span><span class="cell-note muted mono">${s.vm}${s.state === "stopped" ? ", stopped" : ""}</span><span class="mx-flags-inline">${s.flags.map((f) => flag(f)).join("")}</span></th>${cells}<td class="mx-flags">${flags}</td></tr>`;
    })
    .join("");
  const totals = cols
    .map(
      (c, i) =>
        `<td class="mx-cell mono" data-col="${c.key}">${Object.values(F.SERVICES).filter((s) => isOk(c, s.coverage[i])).length}/7</td>`,
    )
    .join("");
  const legend = [
    ["Check", "up"],
    ["Check", "flapping"],
    ["Check", "silent"],
    ["Verification", "verified"],
    ["Backup flag", "no-backup"],
    ["Backup flag", "verification-failed"],
    ["Backup flag", "overdue"],
    ["Restore proof", "passed"],
    ["Backup flag", "proof-stale"],
    ["Backup flag", "unproven"],
    ["Expiry", "valid"],
    ["Expiry", "expiring"],
    ["Coverage", "covered"],
    ["Coverage", "gap"],
    ["Drift", "in-sync"],
    ["Drift", "drifted"],
    ["Drift", "unchecked"],
  ]
    .map(([f, s]) => pill(f, s))
    .join("");
  // Narrow (fix 1): a list of services with only their gaps; each row opens the entity page.
  const gapRows = Object.entries(F.SERVICES).map(([name, s]) => ({
    name,
    s,
    rt: isOk(cols[RT], s.coverage[RT]) ? "ok" : "gap",
    gaps: s.coverage.map((st, i) => [cols[i], st]).filter(([c, st]) => !isOk(c, st)),
  }));
  const withGaps = gapRows.filter((r) => r.gaps.length);
  const clean = gapRows.filter((r) => !r.gaps.length);
  const gapItem = ({ name, s, gaps, rt }) => {
    const inner = `<span class="gl-top"><span class="gl-name">${icon("stack")}<span class="mono">${name}</span></span><span class="muted gl-count">${gaps.length} ${gaps.length === 1 ? "gap" : "gaps"}</span>${icon("chevron", "gl-go")}</span><span class="gl-vm muted mono">${s.vm}${s.state === "stopped" ? ", stopped" : ""}</span><span class="gl-gaps">${gaps.map(([c, st]) => `<span class="gl-gap" data-col="${c.key}"><span class="gl-col">${c.label}</span>${pill(...F.cellOf(c, st))}</span>`).join("")}</span>`;
    return `<li data-rt="${rt}">${name === "photos" ? go("service", inner, { cls: "gl-row" }) : inert(inner, "gl-row")}</li>`;
  };
  const gapsList = `<div class="gaps" aria-labelledby="gaps-h"><h2 id="gaps-h">Gaps <span class="n mono" aria-hidden="true">${withGaps.length}</span><span class="sr-only">: ${withGaps.length} services</span><span class="muted gaps-sub">services with a gap, worst first</span></h2><ul class="gaps-list">${withGaps
    .sort((a, b) => b.gaps.length - a.gaps.length)
    .map(gapItem)
    .join(
      "",
    )}</ul><p class="gaps-clean">${pill("Coverage", "covered", { count: clean.length })} <span>covered in all 8 columns: ${clean.map((r) => `<span class="mono">${r.name}</span>`).join(", ")}</span></p><div class="gaps-reports"><h2 id="gr-h">Reports</h2><ul aria-labelledby="gr-h">${F.REPORTS.map((r) => `<li>${r === "Backups" ? go("backups", r, { cls: "chip-btn" }) : inert(r, "chip-btn")}</li>`).join("")}</ul></div></div>`;
  return `<div class="hl-bar" role="status">${icon("filter")}<span><span class="strong">Gaps in Restore-tested: 3 cells highlighted, 3 of 7 services shown</span> <span class="muted">by the assistant</span></span><button type="button" class="btn" data-action="undo-highlight">${icon("close")}Clear</button></div><div class="tbl-wrap mx-wrap"><table class="tbl matrix"><caption class="sr-only">Coverage: each service against eight kinds of cover, and what needs you</caption><thead><tr><th scope="col">Service</th>${head}<th scope="col" class="mx-flags">Needs you</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">Covered</th>${totals}<td class="mx-flags muted">8 items across 5 services</td></tr></tfoot></table></div>
<details class="legend mx-legend" open><summary>Legend: a cell is a pill without its label</summary><div class="legend-pills">${legend}</div></details>
<p class="muted note mx-note">Backed up shows the subject's worst backup flag, or the verification of its newest backup. Restore-tested shows its worst proof flag, or passed. Rows are ordered by what needs you first. A column heading opens its report: that column across the estate.</p>
${gapsList}`;
}

// ---- Entity page with tabs --------------------------------------------------------------------------

const TABS = [
  ["overview", "Overview"],
  ["backups", "Backups", ["Backup flag", "proof-stale"]],
  ["health", "Health"],
  ["changes", "Changes", ["Run", "input-required"]],
  ["deps", "Dependencies"],
  ["logs", "Logs"],
  ["docs", "Docs"],
  ["secrets", "Secrets"],
];

function entityPage() {
  const s = photosSections();
  const tabs = TABS.map(
    ([k, label, f], i) =>
      `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${i === 0}" aria-controls="panel-${k}" tabindex="${i === 0 ? 0 : -1}">${label}${f ? flag(f, { compact: true, name: label }) : ""}</button>`,
  ).join("");
  // Fix 7: on a narrow screen the tabs are a menu button that shows the current tab.
  const menu = `<div class="tab-menu"><button type="button" class="btn tab-menu-btn" id="tab-menu-btn" data-action="tab-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="tab-menu-list"><span class="muted">Section</span><span class="strong" id="tab-menu-cur">Overview</span>${icon("chevronDown")}</button><ul class="tab-menu-list" id="tab-menu-list" role="menu" aria-label="Sections of photos" hidden>${TABS.map(([k, label, f], i) => `<li role="none"><button type="button" role="menuitemradio" aria-checked="${i === 0}" data-tab-pick="${k}"><span>${label}</span>${f ? flag(f) : ""}</button></li>`).join("")}</ul></div>`;
  const open = (k, l) =>
    `<button type="button" class="btn ghost" data-open-tab="${k}">${l}${icon("chevron")}</button>`;
  const glance = `<section class="card" aria-labelledby="glance-h"><header class="card-head"><h2 id="glance-h">At a glance</h2><span class="muted card-meta">One line per tab</span></header><ul class="rows glance">
<li><span class="g-k">Backups</span><span class="row-main">${pill("Verification", "verified")} 1 d ago ${pill("Backup flag", "proof-stale", { detail: "194 d" })}</span>${open("backups", "Backups")}</li>
<li><span class="g-k">Health</span><span class="row-main">${pill("Check", "up", { count: 4 })} of 4 checks</span>${open("health", "Health")}</li>
<li><span class="g-k">Changes</span><span class="row-main">${pill("Run", "input-required")} investigator paused at 14:18</span>${open("changes", "Changes")}</li>
<li><span class="g-k">Dependencies</span><span class="row-main">Depends on 3, used by 0</span>${open("deps", "Dependencies")}</li>
<li><span class="g-k">Logs</span><span class="row-main mono">14:19:52 GET /api/assets 200 2412ms</span>${open("logs", "Logs")}</li>
<li><span class="g-k">Docs</span><span class="row-main">3 documents, newest 9 days old</span>${open("docs", "Docs")}</li>
<li><span class="g-k">Secrets</span><span class="row-main">3 names, oldest rotation 210 d ago</span>${open("secrets", "Secrets")}</li>
</ul></section>`;
  const svcInbox = `<section class="svc-inbox" aria-labelledby="svc-inbox-h"><h2 id="svc-inbox-h">In your inbox</h2><ul>${[
    "proof",
    "agent",
  ]
    .map((id) => {
      const i = F.INBOX.find((x) => x.id === id);
      return `<li>${go("inbox", `${flag(i.pill)}<span>${esc(i.title)}</span>${icon("chevron")}`, { item: id, cls: "svc-inbox-item" })}</li>`;
    })
    .join("")}</ul></section>`;
  const panels = {
    overview: `${svcInbox}<div class="svc-grid"><div class="svc-col">${s.explain}${glance}</div><div class="svc-col">${s.placement}</div></div>`,
    backups: `<div class="tab-stack bk-detail">${s.backups}${s.backupRuns}</div>`,
    health: s.health,
    changes: s.changes,
    deps: s.deps,
    logs: s.logs,
    docs: s.docs,
    secrets: s.secrets,
  };
  const actions = [
    `<button type="button" class="btn">Restart</button>`,
    `<button type="button" class="btn">Deploy</button>`,
    askBtn(`Ask about photos ${kbd("Ctrl J")}`),
  ];
  return `${photosHeader(actions)}<div class="tabs" role="tablist" aria-label="photos">${tabs}</div>${menu}${TABS.map(([k], i) => `<div class="tab-panel" role="tabpanel" id="panel-${k}" aria-labelledby="tab-${k}" tabindex="0"${i === 0 ? "" : " hidden"}>${panels[k]}</div>`).join("")}`;
}

// ---- Command bar: go to and run; a question is handed to the assistant panel ---------------------------

function commandBar() {
  const goItem = (kind, name, target, sub, item) => {
    const inner = `${icon(kind)}<span class="mono ci-main">${name}</span><span class="muted ci-sub">${sub}</span>`;
    return `<li data-text="${name} ${sub}">${target ? go(target, inner, { cls: "cmd-item", item }) : inert(inner, "cmd-item")}</li>`;
  };
  const entities = [
    goItem("bell", "Inbox", "inbox", "8 items"),
    goItem("stack", "photos", "service", "service on vm-example-02"),
    goItem("realm", F.REALM, "coverage", "estate, coverage"),
    ...Object.entries(F.SERVICES)
      .filter(([n]) => n !== "photos")
      .map(([n, s]) => goItem("stack", n, null, `service on ${s.vm}`)),
    ...F.VMS.map((v) => goItem("vm", v.name, null, `VM, ${v.state}`)),
    goItem("host", F.NODE.name, null, "node"),
    goItem("share", "share-example-01", null, "share"),
    goItem("plan", "Plans", "plan", "page"),
    goItem("timeline", "Timeline", "timeline", "page"),
    goItem("run", "Agents", "run", "page"),
    goItem("ask", "Ask", "ask", "conversations, full screen"),
  ].join("");
  const reports = F.REPORTS.map((r) =>
    goItem("report", `${r} report`, r === "Backups" ? "backups" : null, "across the estate"),
  ).join("");
  const runItem = (label, scope) =>
    `<li data-text="${label}" data-for-scope="${scope}"><button type="button" class="cmd-item">${icon("deploy")}<span class="ci-main">${label}</span><span class="muted ci-sub">opens a plan</span></button></li>`;
  const runs = [
    runItem("Restart photos", "entity"),
    runItem("Deploy photos", "entity"),
    runItem("Back up vm-example-02 now", "entity"),
    runItem("Run a drift check on every stack", "realm"),
    runItem("Start an investigator run", "realm"),
  ].join("");
  return `<div class="cmd-scrim" data-action="close-cmd" hidden></div>
<div class="cmd" id="cmd" role="dialog" aria-modal="true" aria-labelledby="cmd-label" data-scope="realm" hidden>
<div class="cmd-input">${icon("search", "cmd-ic")}<label class="sr-only" id="cmd-label" for="cmd-q">Go to, run or ask</label><input id="cmd-q" type="text" autocomplete="off" spellcheck="false" placeholder="Go to, run or ask"><button type="button" class="btn ghost cmd-esc" data-action="close-cmd" aria-label="Close the command bar">${kbd("Esc")}</button></div>
<div class="cmd-list">
<section aria-labelledby="cg-ask"><h2 id="cg-ask">Ask</h2><ul><li data-keep><button type="button" class="cmd-item" data-action="cmd-ask">${icon("sparkles")}<span class="ci-main"><span id="cmd-ask-text">Ask the assistant about this view</span></span><span class="muted ci-sub">opens the panel ${kbd("Ctrl J")}</span></button></li></ul></section>
<section aria-labelledby="cg-go"><h2 id="cg-go">Go to</h2><ul>${entities}</ul></section>
<section aria-labelledby="cg-rep"><h2 id="cg-rep">Reports</h2><ul>${reports}</ul></section>
<section aria-labelledby="cg-run"><h2 id="cg-run">Run</h2><ul>${runs}</ul></section>
<p class="cmd-empty muted" hidden>Nothing matches. Press Enter to ask the assistant.</p>
</div>
<div class="cmd-foot muted"><span>${kbd("↑")}${kbd("↓")} move</span><span>${kbd("Enter")} open, or ask when it is a question</span><span>${kbd("Esc")} close</span></div>
</div>`;
}

// ---- Ask, full screen: the History rail as built, showing a conversation that began in the panel ------

function askScreen() {
  const items = F.HISTORY.map(
    (h) =>
      `<li><a href="#" data-inert class="rail-item"><span class="ri-title">${esc(h.title)}</span><span class="ri-meta muted">${h.when}, ${h.turns} ${h.turns === 1 ? "turn" : "turns"}</span></a></li>`,
  ).join("");
  return `<div class="ask-layout" data-rail="closed">
<nav class="rail" id="ask-rail" aria-label="Conversations"><div class="rail-head"><h2>Conversations</h2><button type="button" class="btn icon ghost rail-close" data-action="toggle-rail" aria-label="Close conversations">${icon("close")}</button></div><button type="button" class="btn rail-new">${icon("plus")}New conversation</button><ul class="rail-list"><li><a href="#ask" data-inert class="rail-item" aria-current="page"><span class="ri-title" id="ask-title"></span><span class="ri-ctx" id="ask-rail-ctx"></span><span class="ri-meta muted" id="ask-meta"></span></a></li>${items}</ul>${inert("All conversations", "rail-all")}</nav>
<div class="scrim" data-action="toggle-rail" hidden></div>
<div class="ask-main"><div class="conv-head"><div class="col head-row"><button type="button" class="btn rail-toggle" data-action="toggle-rail" aria-expanded="false" aria-controls="ask-rail">${icon("rail")}Conversations</button><div class="page-head"><div><h1>Ask</h1><p class="muted">Answers cite the sources they draw on. Each citation shows whether it was checked.</p><p class="scope-line"><span class="muted">Began in the assistant panel, looking at</span> <span class="ctx-chips" id="ask-ctx"></span><a href="#inbox" class="ask-back" id="ask-back" data-action="ask-back">Back to the page</a></p></div></div></div></div>
<div class="conv-scroll" role="region" aria-label="Conversation" tabindex="0"><div class="col" id="ask-conv"></div></div>
<div class="prompt-dock"><div class="col"><form class="prompt"><label for="ask-q">Ask a follow-up</label><textarea id="ask-q" rows="2" maxlength="2000" placeholder="Ask a follow-up"></textarea><div class="prompt-bar"><span class="muted">Ctrl+Enter to send</span><span class="grow"></span><button type="button" class="btn ghost">New conversation</button><button type="button" class="btn primary" disabled>${icon("send")}Ask</button></div></form></div></div>
</div></div>`;
}

/** The breadcrumb row of an Estate page, with the Tree button the docked panel makes necessary under 1600 px. */
const treeBar = (items) =>
  `<div class="tree-bar"><button type="button" class="btn tree-bar-btn" data-action="toggle-tree" aria-expanded="false" aria-controls="tree">${icon("tree")}Tree</button>${items.length ? crumbs(items) : ""}</div>`;

// ---- The page ----------------------------------------------------------------------------------------

export function renderHybrid() {
  const reportsNav = `<nav class="report-tabs" aria-label="Reports">${F.REPORTS.map((r) => (r === "Backups" ? `<a href="#backups" data-go="backups" aria-current="page">${r}</a>` : inert(r))).join("")}</nav>`;
  const screens = [
    screen("inbox", inbox(), "fill"),
    screen(
      "coverage",
      page(
        `${treeBar([inert("Estate"), `<span aria-current="page">Coverage</span>`])}${pageHead("Coverage", `${F.REALM}: 7 services against 8 kinds of cover.`, askBtn("Ask about coverage"))}${matrix()}`,
      ),
    ),
    screen("service", page(`${treeBar([])}${entityPage()}`)),
    screen(
      "backups",
      page(
        `${treeBar([go("coverage", "Estate"), go("coverage", "Coverage"), `<span aria-current="page">Backups</span>`])}${pageHead("Backups", "The Backed up and Restore-tested columns of the matrix, opened across the estate. This is the Backups page as built, inside this shell.", askBtn("Ask about this report"))}${reportsNav}${backupsSources()}${backupsTable()}`,
      ),
    ),
    screen(
      "plan",
      page(
        `${crumbs([inert("Plans"), `<span aria-current="page">plan-0041</span>`])}${pageHead(F.PLAN.title, "A plan waits for your approval. Nothing runs until you approve and apply it.", askBtn("Ask about this plan"))}${planCard()}`,
      ),
    ),
    screen(
      "timeline",
      page(
        `${pageHead("Timeline", "What changed, who or what changed it, in one list.", askBtn("Ask about the timeline"))}<div class="filter-bar" role="status">${icon("filter")}<span><span class="strong">Filtered to vm-example-03</span> <span class="muted">by the assistant · 5 of 16 events</span></span><button type="button" class="btn" data-action="undo-filter">${icon("undo")}Clear the filter</button></div>${timelineBody(go("inbox", "Open the incident", { item: "incident" }))}`,
      ),
    ),
    screen(
      "run",
      page(`${crumbs([inert("Agents"), `<span aria-current="page">run-0117</span>`])}${runBody()}`),
    ),
    screen("ask", askScreen(), "fill"),
  ].join("\n");
  return `<div class="app b-app c-app h-app" data-tree="closed">${skip}
<header class="topbar" role="banner"><button type="button" class="btn icon ghost tree-toggle-btn" data-action="toggle-tree" aria-expanded="false" aria-controls="tree" aria-label="Estate tree">${icon("tree")}</button><a href="#home" class="home-link" data-action="go-home" aria-label="infra-plane, home">${wordmark}</a><button type="button" class="cmd-field" data-action="open-cmd" aria-haspopup="dialog" aria-label="Open the command bar: go to, run or ask">${icon("search")}<span class="cf-text">Go to, run or ask</span>${kbd("Ctrl K")}</button>${nav()}<span class="grow"></span>${assistantButton}${themeToggle}${userMenu}</header>
<div class="h-body">
${tree()}
<div class="scrim tree-scrim" data-action="toggle-tree" hidden></div>
<main id="main" tabindex="-1">
${screens}
</main>
${panel()}
</div>
${commandBar()}${hoverCard}</div>`;
}
