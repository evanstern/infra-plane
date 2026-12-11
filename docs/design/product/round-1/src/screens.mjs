// The bodies of the screens that every option shows. The same content in each; the options wrap
// them in their own structure (src/option-*.mjs).
import * as F from "./fixture.mjs";
import {
  actor,
  ageMeter,
  answer,
  blastList,
  card,
  diffView,
  ent,
  entityHeader,
  esc,
  flag,
  go,
  icon,
  inert,
  kbd,
  pill,
  sourcesSummary,
  sparkline,
  timelineList,
  timelineRow,
  toolRow,
} from "./parts.mjs";

// ---- Service page: photos ------------------------------------------------------------------------

const photosBackup = F.BACKUPS.find((b) => b.service === "photos");

export function photosHeader(actions) {
  return entityHeader({
    kind: "service",
    kindLabel: "Service",
    name: "photos",
    crumbs: [
      inert(F.NODE.name),
      inert("vm-example-02"),
      `<span aria-current="page">stack photos</span>`,
    ],
    pills: [
      pill("VM", "running"),
      pill("Backup", "verified"),
      ...F.SERVICES.photos.flags.map((f) => flag(f)),
    ],
    actions,
  });
}

/** The sections of the service page, keyed so that an option can place them (grid or tabs). */
export function photosSections() {
  const explain = `<section class="card explain" aria-labelledby="explain-h"><header class="card-head"><h2 id="explain-h">Explain this</h2><span class="muted card-meta">A cited answer, generated ${F.NOW}</span><span class="grow"></span>${go("ask", "Ask a follow-up")}</header><div class="card-body">${answer(F.EXPLAIN)}${sourcesSummary(F.EXPLAIN)}</div></section>`;

  const placement = card(
    "Placement",
    `<dl class="facts wide"><dt>Node</dt><dd>${ent(F.NODE.name, "host")} ${pill("Node", "online")}</dd><dt>VM</dt><dd>${ent("vm-example-02", "vm")} ${pill("VM", "running")}</dd><dt>Stack</dt><dd>${ent("photos", "stack")} <span class="muted">2 containers</span></dd><dt>Image</dt><dd><span class="mono">photos:1.118.2</span> ${pill("Update", "current")}</dd></dl>`,
  );

  const backups = card(
    "Backups",
    `<div class="kv-row"><span class="kv"><span class="k">Last run</span><span>${photosBackup.last}</span>${pill("Backup", "verified")}</span><span class="kv"><span class="k">Size</span>${sparkline(photosBackup.spark)}</span><span class="kv"><span class="k">Restore proof</span>${ageMeter(photosBackup.proof)}</span></div><p class="muted note">The last restore test was 94 days ago. The limit for this service is 90 days. Size is forecast to reach the 250 GB quota in about 5 weeks.</p><div class="row-actions"><button type="button" class="btn">Schedule a restore test</button><span class="muted">Opens a plan</span></div>`,
    { link: go("backups", "All backups") },
  );

  const health = card(
    "Health checks",
    `<ul class="rows">${F.PHOTOS.checks
      .map(
        (c) =>
          `<li>${pill("Check", c.state)}<span class="mono row-main">${esc(c.name)}</span><span class="muted">${esc(c.detail)}</span><span class="muted mono row-age">${c.age}</span></li>`,
      )
      .join("")}</ul>`,
    { meta: "4 of 4 up", flush: true },
  );

  const deps = card(
    "Dependencies",
    `<h3 class="sub">Depends on</h3><ul class="blast">${F.PHOTOS.dependsOn
      .map(
        (d) =>
          `<li><span class="blast-ent">${ent(d.name, d.kind)}</span><span class="blast-rel">${esc(d.relation)}</span><span class="blast-effect"></span></li>`,
      )
      .join("")}</ul><h3 class="sub">Used by</h3><p class="muted">Nothing depends on photos.</p>`,
  );

  const secrets = card(
    "Secrets",
    `<table class="tbl compact"><thead><tr><th scope="col">Name</th><th scope="col">Used by</th><th scope="col">Rotated</th></tr></thead><tbody>${F.PHOTOS.secrets
      .map(
        (s) =>
          `<tr><th scope="row" class="mono">${s.name}</th><td class="muted">${s.used}</td><td class="mono">${s.rotated}</td></tr>`,
      )
      .join("")}</tbody></table>`,
    { meta: "Names only. Values are never shown.", flush: true },
  );

  const docs = card(
    "Documents",
    `<ul class="rows">${F.PHOTOS.docs
      .map(
        (d) =>
          `<li>${icon("doc", "row-ic")}${inert(`<span class="mono">${d.path}</span>`, "row-main")}<span class="mono muted">${d.version}</span><span class="muted row-age">${d.updated}</span></li>`,
      )
      .join("")}</ul>`,
    { flush: true },
  );

  const changes = card(
    "Recent changes",
    `<ol class="tl-list mini">${F.PHOTOS.changes.map(timelineRow).join("")}</ol>`,
    { link: go("timeline", "Timeline"), flush: true },
  );

  const logs = card(
    "Logs",
    `<pre class="log mono" tabindex="0" aria-label="Last log lines of photos">${F.PHOTOS.logs.map(esc).join("\n")}</pre>`,
    { meta: "Last 5 lines, both containers", flush: true },
  );

  return { explain, placement, backups, health, deps, secrets, docs, changes, logs };
}

/** The service page as one page of sections (A and B). */
export function photosPage(actions, before = "") {
  const s = photosSections();
  return `${photosHeader(actions)}${before}<div class="svc-grid"><div class="svc-col">${s.explain}${s.backups}${s.health}${s.changes}</div><div class="svc-col">${s.placement}${s.deps}${s.secrets}${s.docs}</div></div>`;
}

// ---- Backups across the estate -------------------------------------------------------------------

export function backupsSummary() {
  const count = (k, list) => list.filter((b) => (k === b.state ? 1 : 0)).length;
  const proofs = F.BACKUPS.map((b) => ({ state: b.proof.state }));
  return `<div class="summary" role="group" aria-label="Backups summary"><span class="sum-label">Backups</span>${["failed", "missing", "verified", "unverified"].map((k) => pill("Backup", k, { count: count(k, F.BACKUPS) })).join("")}<span class="sum-label">Restore proofs</span>${["overdue", "due", "fresh", "none"].map((k) => pill("Proof age", k, { count: count(k, proofs) })).join("")}</div>`;
}

export function backupsTable() {
  const rows = F.BACKUPS.map((b) => {
    const action = b.gap
      ? `<button type="button" class="btn">Open a plan to add it</button>`
      : b.state === "failed"
        ? `<button type="button" class="btn">Open a retry plan</button>`
        : b.proof.state === "overdue"
          ? `<button type="button" class="btn">Schedule a restore test</button>`
          : "";
    return `<tr${b.gap ? ' class="gap"' : ""}><th scope="row"><span class="cell-main">${ent(b.service, "service")}</span>${b.note ? `<span class="cell-note muted">${esc(b.note)}</span>` : ""}</th><td data-label="Last run" class="mono">${b.last ?? "never"}</td><td data-label="Verify">${pill("Backup", b.state)}</td><td data-label="Size trend">${b.spark ? sparkline(b.spark) : `<span class="muted">no data</span>`}</td><td data-label="Restore proof">${ageMeter(b.proof)}</td><td class="cell-action">${action}</td></tr>`;
  }).join("");
  return `<div class="tbl-wrap"><table class="tbl stack backups"><caption class="sr-only">Backups per service: last run, verify status, size trend and restore-proof age</caption><thead><tr><th scope="col">Service</th><th scope="col">Last run</th><th scope="col">Verify</th><th scope="col">Size trend, 30 d</th><th scope="col">Restore proof</th><th scope="col"><span class="sr-only">Next action</span></th></tr></thead><tbody>${rows}</tbody></table></div><p class="muted legend-note">Size trend: solid line is the last 30 days, dashed is the forecast, the grey line is the quota. Restore proof: age of the last successful restore test against the limit of 90 days.</p>`;
}

// ---- Approve a change ----------------------------------------------------------------------------

export function planCard() {
  const p = F.PLAN;
  const steps = p.steps
    .map(
      ([kind, params], i) =>
        `<li><div class="step-main"><span class="strong">Step ${i + 1}:</span> <span class="mono">${kind}</span> <span class="mono muted">${esc(params)}</span></div>${pill("Step", "pending")}</li>`,
    )
    .join("");
  const fp = p.fingerprint.map(([k, v]) => `<dt>${k}</dt><dd class="mono">${esc(v)}</dd>`).join("");
  return `<article class="plan-card" aria-labelledby="plan-h">
<div class="plan-status"><h2 id="plan-h" class="mono">${p.id}</h2>${pill("Plan", "pending")}<span class="muted">Requested by</span>${actor(["agent", p.requestedBy.name])}<span class="muted">at ${p.createdAt}</span><span class="grow"></span><span class="muted">Expires ${p.expires} <span class="mono strong fg">(${p.left} left)</span></span></div>
<div class="plan-cols">
<div class="plan-col">
<section class="plan-sec"><h3>Target</h3><p><span class="strong">${p.target}</span> on ${ent(p.vm, "vm")}, node ${F.NODE.name}</p><p class="mono raw"><span class="sans muted">Raw action:</span> ${esc(p.action)}</p><p class="expected">Expected result: ${p.expected}</p></section>
<section class="plan-sec"><h3>The change</h3>${diffView(p.diff, "Compose file, deployed against plan")}<p class="muted note">One line changes. Nothing is removed from the host.</p></section>
<section class="plan-sec"><h3>Exact command</h3><pre class="cmdline mono" tabindex="0" aria-label="Command run on ${p.vm}"><span class="muted">${p.vm} $</span> ${esc(p.command)}</pre></section>
<section class="plan-sec guard"><h3>${icon("ShieldCheck")}Snapshot before the change</h3><p>Step 1 takes the snapshot <span class="mono">pre-deploy-${p.id}</span> of ${p.vm} before anything else runs. If the snapshot fails, the plan stops and nothing is deployed.</p><p class="muted">The update moves the database schema from 41 to 42, which cannot be undone in place. Going back is a rollback to this snapshot: a separate, destructive plan.</p></section>
<section class="plan-sec"><h3>Steps</h3><ol class="steps">${steps}</ol></section>
</div>
<div class="plan-col ctx">
<section class="plan-sec"><h3>Blast radius <span class="muted">2 dependents</span></h3>${blastList(p.blast)}<h4 class="sub">Not affected</h4>${blastList([p.untouched])}</section>
<section class="plan-sec"><h3>What 1.43.0 changes</h3><p>${pill("Update", "available")} <span class="mono">1.42.1 to 1.43.0</span></p><ul class="bullets">${F.CHANGELOG.map((c) => `<li>${c}</li>`).join("")}</ul><p class="muted note">Summary of the upstream changelog. ${inert("Read the full changelog")}</p></section>
<section class="plan-sec"><h3>Drift fingerprint</h3><dl class="facts">${fp}</dl><p class="muted note">Apply is refused if the stack no longer matches this state.</p></section>
</div>
</div>
<div class="approve-bar" role="group" aria-label="Decision"><button type="button" class="btn primary">Approve ${kbd("Ctrl")}${kbd("Enter")}</button><button type="button" class="btn">Reject</button><span class="muted">Approving sends plan version 1, the one shown here. Apply is a second step.</span></div>
</article>`;
}

// ---- Timeline ------------------------------------------------------------------------------------

export function timelineBody(incidentLink = inert("Open the incident")) {
  const filters = ["All", "Changes", "Deploys", "Backups", "Alerts", "Agents"]
    .map(
      (f, i) =>
        `<button type="button" class="chip-btn" aria-pressed="${i === 0}">${f}</button>`,
    )
    .join("");
  return `<div class="filters" role="group" aria-label="Filter by kind">${filters}<span class="grow"></span><span class="muted">Last 24 hours, newest first. Now is ${F.NOW}.</span></div><div class="card"><div class="card-body flush">${timelineList(F.TIMELINE, incidentLink)}</div></div>`;
}

// ---- Agent run -----------------------------------------------------------------------------------

export function runBody() {
  const r = F.RUN;
  const planLink = go("approve", "plan-0042", { cls: "mono" });
  const hyp = r.hypotheses
    .map(
      (h) =>
        `<li data-hyp="${h.state}"><span class="tag">${icon(h.state === "leading" ? "chevron" : "Ban")}${h.state}</span><div><p class="strong">${esc(h.text)}</p><p class="muted">${esc(h.why)}</p></div></li>`,
    )
    .join("");
  return `<header class="run-head"><div class="eh-main"><span class="eh-kind" title="Agent run">${icon("run")}<span class="sr-only">Agent run</span></span><div class="eh-names"><h1>Investigate: "${esc(r.goal)}"</h1><p class="muted"><span class="mono">${r.id}</span>, started ${r.started} by ${actor(["operator", r.startedBy])}</p></div></div><div class="eh-pills">${pill("Run", "input-required")}${actor(["agent", r.agent])}<span class="muted">${r.calls.length} tool calls</span></div></header>
<section class="paused" aria-labelledby="paused-h"><h2 id="paused-h">${icon("Hand")}The run is paused and waits for you</h2><p>The investigator proposed ${planLink}: raise the memory of <span class="mono">vm-example-02</span> from 4 GB to 8 GB. It cannot apply the plan. When the plan is applied, the run resumes and checks the response time of photos again.</p><div class="row-actions">${go("approve", "Review and approve plan-0042", { cls: "btn primary" })}<button type="button" class="btn">Reply to the agent</button><button type="button" class="btn">Cancel the run</button></div><p class="muted note">In this mock-up the link opens the Approve screen, which shows the media-server plan.</p></section>
<div class="run-grid"><div class="run-col">
${card("Tool calls", `<ol class="tools">${r.calls.map((c, i) => toolRow(c, i, planLink)).join("")}</ol>`, { meta: `${r.calls.length} calls: 6 read-only, 1 write proposal`, flush: true })}
</div><div class="run-col">
${card("Hypotheses", `<ol class="hyps">${hyp}</ol>`, { meta: "1 leading, 2 ruled out" })}
${card("Runbook loaded", `<p>${icon("runbook", "row-ic")} ${inert(`<span class="mono">${r.runbook.path}</span>`)} <span class="mono muted">${r.runbook.version}</span></p><p class="muted note">${r.runbook.steps} steps. The run is at step 4: propose a fix and wait for approval.</p>`)}
${card("Scope of the key", `<p>${actor(["agent", r.agent])}</p><p class="muted note">Read tools on inventory, checks, metrics and logs. It can propose plans; it cannot approve or apply them.</p>`)}
</div></div>`;
}

// ---- Ask (the History rail, as built) ------------------------------------------------------------

export const scopeChip = (kind, label, removable = true) =>
  `<span class="scope-chip"><span class="sr-only">Scope: </span>${icon(kind)}<span class="mono">${esc(label)}</span>${removable ? `<button type="button" class="scope-x" aria-label="Remove scope ${esc(label)}">${icon("close")}</button>` : ""}</span>`;

export function askTurn() {
  return `<article class="turn"><div class="message" data-from="user"><h2 class="msg-label">Question 1</h2><p class="q-text">${esc(F.ASK.question)}</p></div><div class="message" data-from="assistant"><p class="msg-label">Answer</p>${answer(F.ASK)}${sourcesSummary(F.ASK)}</div></article>`;
}

/** The Ask screen. `scope` is a scope chip; without one the screen is exactly the built one. */
export function askScreen(scope = "") {
  const items = [
    `<li><a href="#" data-inert class="rail-item" aria-current="page"><span class="ri-title">${esc(F.ASK.question)}</span><span class="ri-meta muted">Today, 1 turn</span></a></li>`,
    ...F.HISTORY.map(
      (h) =>
        `<li><a href="#" data-inert class="rail-item"><span class="ri-title">${esc(h.title)}</span><span class="ri-meta muted">${h.when}, ${h.turns} ${h.turns === 1 ? "turn" : "turns"}</span></a></li>`,
    ),
  ].join("");
  const scopeLine = scope
    ? `<p class="scope-line"><span class="muted">Answers are scoped to</span> ${scope}</p>`
    : "";
  return `<div class="ask-layout" data-rail="closed">
<nav class="rail" id="ask-rail" aria-label="Conversations"><div class="rail-head"><h2>Conversations</h2><button type="button" class="btn icon ghost rail-close" data-action="toggle-rail" aria-label="Close conversations">${icon("close")}</button></div><button type="button" class="btn rail-new">${icon("plus")}New conversation</button><ul class="rail-list">${items}</ul>${inert("All conversations", "rail-all")}</nav>
<div class="scrim" data-action="toggle-rail" hidden></div>
<div class="ask-main"><div class="conv-head"><div class="col head-row"><button type="button" class="btn rail-toggle" data-action="toggle-rail" aria-expanded="false" aria-controls="ask-rail">${icon("rail")}Conversations</button><div class="page-head"><div><h1>Ask</h1><p class="muted">Answers cite the sources they draw on. Each citation shows whether it was checked.</p>${scopeLine}</div></div></div></div>
<div class="conv-scroll" role="region" aria-label="Conversation" tabindex="0"><div class="col">${askTurn()}</div></div>
<div class="prompt-dock"><div class="col"><form class="prompt"><label for="ask-q">Ask a follow-up</label><textarea id="ask-q" rows="2" maxlength="2000" placeholder="How do I prune the container logs of wiki?"></textarea><div class="prompt-bar">${scope ? scope : ""}<span class="muted">Ctrl+Enter to send</span><span class="grow"></span><button type="button" class="btn ghost">New conversation</button><button type="button" class="btn primary" disabled>${icon("send")}Ask</button></div></form></div></div>
</div></div>`;
}
