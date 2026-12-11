// The bodies of the screens (from round 1), wrapped by src/hybrid.mjs.
import * as F from "./fixture.mjs";
import {
  actor,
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
  sizeTrend,
  sourcesSummary,
  timelineList,
  timelineRow,
  toolRow,
} from "./parts.mjs";

// ---- Service page: photos ------------------------------------------------------------------------

const photosSubject = F.SUBJECTS.find((x) => x.key === "service:photos");
const flagPills = (flags) =>
  flags.length
    ? flags.map((f) => pill("Backup flag", f)).join("")
    : `<span class="muted">none</span>`;
const verification = (n) =>
  `<span${n.reason ? ` title="${esc(n.reason)}"` : ""}>${pill("Verification", n.verification)}</span>`;

/**
 * Recent backups of photos, as the built subject page lists them (apps/web/app/routes/
 * backups.$key.tsx). `compact` is the assistant's table block: one column of the panel holds three
 * columns, so Source and Outcome are left to the full page.
 */
export function recentBackupsTable(compact = false) {
  const head = compact
    ? ["Taken", "Size", "Verification"]
    : ["Taken", "Source", "Outcome", "Size", "Verification"];
  const row = (r) =>
    compact
      ? `<th scope="row" class="mono">${r.taken}</th><td class="mono">${r.size}</td><td>${pill("Verification", r.verification)}</td>`
      : `<th scope="row" class="mono">${r.taken}</th><td data-label="Source" class="mono">${r.source}</td><td data-label="Outcome">${r.outcome}</td><td data-label="Size" class="mono">${r.size}</td><td data-label="Verification">${pill("Verification", r.verification)}</td>`;
  return `<table class="tbl compact runs${compact ? "" : " stackn"}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${F.PHOTOS.recent.map((r) => `<tr>${row(r)}</tr>`).join("")}</tbody></table>`;
}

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
      pill("Verification", "verified"),
      ...F.SERVICES.photos.flags.map((f) => flag(f)),
    ],
    actions,
  });
}

/** The sections of the service page, keyed so that an option can place them (grid or tabs). */
export function photosSections() {
  const explain = `<section class="card explain" aria-labelledby="explain-h"><header class="card-head"><h2 id="explain-h">Explain this</h2><span class="muted card-meta">A cited answer, generated ${F.NOW}</span><span class="grow"></span><button type="button" class="linkish" data-action="open-panel">Ask a follow-up</button></header><div class="card-body">${answer(F.EXPLAIN)}${sourcesSummary(F.EXPLAIN)}</div></section>`;

  const placement = card(
    "Placement",
    `<dl class="facts wide"><dt>Node</dt><dd>${ent(F.NODE.name, "host")} ${pill("Node", "online")}</dd><dt>VM</dt><dd>${ent("vm-example-02", "vm")} ${pill("VM", "running")}</dd><dt>Stack</dt><dd>${ent("photos", "stack")} <span class="muted">2 containers</span></dd><dt>Image</dt><dd><span class="mono">photos:1.118.2</span> ${pill("Update", "current")}</dd></dl>`,
  );

  // The Backups tab is the built subject page (backups.$key.tsx) inside the entity page: flags,
  // recent backups, restore proofs, and the form that records a proof.
  const proofRows = F.PHOTOS.proofs
    .map(
      (p) =>
        `<tr><th scope="row" class="mono">${p.restored}</th><td data-label="Outcome">${pill("Restore proof", p.outcome)}</td><td data-label="Backup"><span><span class="mono">${p.backup}</span> <span class="muted">taken ${p.backupAt}</span>${p.gone ? `<span class="cell-note muted">This backup no longer exists at its source.</span>` : ""}</span></td><td data-label="Restored to">${esc(p.to)}</td><td data-label="Checks">${esc(p.checks)}</td><td data-label="By">${p.by}</td></tr>`,
    )
    .join("");
  const opts = F.PHOTOS.recent
    .map((r) => `<option>${r.taken} (${r.source}, ${r.id})</option>`)
    .join("");
  const proofForm = `<form class="proof-form" id="proof-form" aria-label="Record restore proof">
<div class="pf-row"><label for="pf-backup">Backup restored</label><select id="pf-backup" required>${opts}</select></div>
<div class="pf-row"><label for="pf-when">When the restore ran</label><input id="pf-when" type="datetime-local" aria-describedby="pf-when-help"><p class="pf-help muted" id="pf-when-help">Local time. Leave empty for now.</p></div>
<div class="pf-row"><label for="pf-to">Restored to</label><input id="pf-to" type="text" required maxlength="200"></div>
<div class="pf-row"><label for="pf-checks">What you checked</label><textarea id="pf-checks" rows="2" required maxlength="2000"></textarea></div>
<fieldset class="pf-row"><legend>Outcome</legend><label class="pf-radio"><input type="radio" name="pf-outcome" checked> Passed</label><label class="pf-radio"><input type="radio" name="pf-outcome"> Failed</label></fieldset>
<div class="pf-row"><label for="pf-evidence">Evidence</label><textarea id="pf-evidence" rows="2" maxlength="10000" aria-describedby="pf-ev-help"></textarea><p class="pf-help muted" id="pf-ev-help">Optional. Command output or notes. At most 10000 characters.</p></div>
<button type="submit" class="btn primary">Record restore proof</button>
</form>`;
  const backups = `<div class="subject-line"><span class="mono muted">${photosSubject.key}</span><span class="muted">service</span>${flagPills(photosSubject.flags)}<span class="muted">Passed proof 194 d old; the limit is ${F.PROOF_LIMIT} d.</span><span class="grow"></span>${go("backups", "All backups")}</div>`;
  const backupRuns = `<section class="card" id="photos-runs" aria-labelledby="runs-h"><header class="card-head"><h2 id="runs-h">Recent backups</h2><span class="muted card-meta">read 2 min ago</span></header><div class="card-body flush"><div class="tbl-wrap flat">${recentBackupsTable()}</div></div></section>
<section class="card" aria-labelledby="proofs-h"><header class="card-head"><h2 id="proofs-h">Restore proofs</h2><span class="muted card-meta">Kept when the backup is pruned</span></header><div class="card-body flush"><div class="tbl-wrap flat"><table class="tbl compact proofs stackn"><thead><tr><th scope="col">Restored</th><th scope="col">Outcome</th><th scope="col">Backup</th><th scope="col">Restored to</th><th scope="col">Checks</th><th scope="col">By</th></tr></thead><tbody>${proofRows}</tbody></table></div></div></section>
<section class="card" aria-labelledby="record-h"><header class="card-head"><h2 id="record-h">Record restore proof</h2><span class="muted card-meta">Operator only</span></header><div class="card-body">${proofForm}</div></section>`;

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

  return { explain, placement, backups, backupRuns, health, deps, secrets, docs, changes, logs };
}

/** The service page as one page of sections (A and B). */
export function photosPage(actions, before = "") {
  const s = photosSections();
  return `${photosHeader(actions)}${before}<div class="svc-grid"><div class="svc-col">${s.explain}${s.backups}${s.health}${s.changes}</div><div class="svc-col">${s.placement}${s.deps}${s.secrets}${s.docs}</div></div>`;
}

// ---- Backups across the estate -------------------------------------------------------------------

/** The built /backups page (apps/web/app/routes/backups.tsx): the sources line, then the subjects. */
export function backupsSources() {
  return `<div class="bk-sources"><span class="muted">Sources:</span>${F.BACKUP_SOURCES.map((x) => `<span class="bk-src"><span class="mono">${x.name}</span>${pill("Node", x.reachable ? "online" : "offline")}</span>`).join("")}<span class="muted">read 2 min ago</span></div>`;
}

export function backupsTable() {
  const flagged = F.SUBJECTS.filter((x) => x.flags.length).length;
  const rows = F.SUBJECTS.map((x) => {
    const n = x.newest;
    const p = x.proof;
    const name =
      x.name === "photos"
        ? go("service", x.name, { item: "backups", cls: "strong" })
        : inert(x.name, "strong");
    const proof = p
      ? `<span class="bk-proof">${pill("Restore proof", p.passed ? "passed" : "failed")}<span>${p.passed ? "passed" : "failed"} ${p.ageDays}d ago</span></span>`
      : `<span class="muted">never</span>`;
    return `<tr${x.flags.length ? ' data-flagged="true"' : ""}><th scope="row"><span class="cell-main">${name} <span class="mono muted bk-key">${x.key}</span></span></th><td data-label="Kind">${x.kind}</td><td data-label="Last backup">${n ? `<span>${n.ago}</span> <span class="muted">${n.outcome}</span>` : `<span class="muted">no backup</span>`}</td><td data-label="Verification">${n ? verification(n) : "-"}</td><td data-label="Size">${sizeTrend(x.sizes)}</td><td data-label="Flags"><span class="bk-flags">${flagPills(x.flags)}</span></td><td data-label="Restore proof">${proof}</td></tr>`;
  }).join("");
  return `<section class="card" aria-labelledby="subjects-h"><header class="card-head"><h2 id="subjects-h">Subjects</h2><span class="muted card-meta">${F.SUBJECTS.length} total, ${flagged} flagged</span></header><div class="card-body flush"><div class="tbl-wrap flat"><table class="tbl stack backups"><caption class="sr-only">Backup subjects: newest backup, verification, size trend, flags and restore proof</caption><thead><tr><th scope="col">Subject</th><th scope="col">Kind</th><th scope="col">Last backup</th><th scope="col">Verification</th><th scope="col">Size</th><th scope="col">Flags</th><th scope="col">Restore proof</th></tr></thead><tbody>${rows}</tbody></table></div></div></section><p class="muted legend-note">Flagged subjects sort first, most severe first. A subject is every VM and every declared service. Proof stale: the newest passed proof is older than ${F.PROOF_LIMIT} days.</p>`;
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
    .map((f, i) => `<button type="button" class="chip-btn" aria-pressed="${i === 0}">${f}</button>`)
    .join("");
  return `<div class="filters" role="group" aria-label="Filter by kind">${filters}<span class="grow"></span><span class="muted">Last 24 hours, newest first. Now is ${F.NOW}.</span></div><div class="card"><div class="card-body flush">${timelineList(F.TIMELINE, incidentLink)}</div></div>`;
}

// ---- Agent run -----------------------------------------------------------------------------------

export function runBody() {
  const r = F.RUN;
  const planLink = go("plan", "plan-0042", { cls: "mono" });
  const hyp = r.hypotheses
    .map(
      (h) =>
        `<li data-hyp="${h.state}"><span class="tag">${icon(h.state === "leading" ? "chevron" : "Ban")}${h.state}</span><div><p class="strong">${esc(h.text)}</p><p class="muted">${esc(h.why)}</p></div></li>`,
    )
    .join("");
  return `<header class="run-head"><div class="eh-main"><span class="eh-kind" title="Agent run">${icon("run")}<span class="sr-only">Agent run</span></span><div class="eh-names"><h1>Investigate: "${esc(r.goal)}"</h1><p class="muted"><span class="mono">${r.id}</span>, started ${r.started} by ${actor(["operator", r.startedBy])}</p></div></div><div class="eh-pills">${pill("Run", "input-required")}${actor(["agent", r.agent])}<span class="muted">${r.calls.length} tool calls</span></div></header>
<section class="paused" aria-labelledby="paused-h"><h2 id="paused-h">${icon("Hand")}The run is paused and waits for you</h2><p>The investigator proposed ${planLink}: raise the memory of <span class="mono">vm-example-02</span> from 4 GB to 8 GB. It cannot apply the plan. When the plan is applied, the run resumes and checks the response time of photos again.</p><div class="row-actions">${go("plan", "Review and approve plan-0042", { cls: "btn primary" })}<button type="button" class="btn">Reply to the agent</button><button type="button" class="btn">Cancel the run</button></div><p class="muted note">In this mock-up the link opens the plan page, which shows plan-0041.</p></section>
<div class="run-grid"><div class="run-col">
${card("Tool calls", `<ol class="tools">${r.calls.map((c, i) => toolRow(c, i, planLink)).join("")}</ol>`, { meta: `${r.calls.length} calls: 6 read, 1 that makes a plan`, flush: true })}
</div><div class="run-col">
${card("Hypotheses", `<ol class="hyps">${hyp}</ol>`, { meta: "1 leading, 2 ruled out" })}
${card("Runbook loaded", `<p>${icon("runbook", "row-ic")} ${inert(`<span class="mono">${r.runbook.path}</span>`)} <span class="mono muted">${r.runbook.version}</span></p><p class="muted note">${r.runbook.steps} steps. The run is at step 4: propose a fix and wait for approval.</p>`)}
${card("Scope of the key", `<p>${actor(["agent", r.agent])}</p><p class="muted note">Read tools on inventory, checks, metrics and logs. It can propose plans; it cannot approve or apply them.</p>`)}
</div></div>`;
}

// ---- Ask (the History rail, as built) ------------------------------------------------------------

export const scopeChip = (kind, label, removable = true) =>
  `<span class="scope-chip"><span class="sr-only">Scope: </span>${icon(kind)}<span class="mono">${esc(label)}</span>${removable ? `<button type="button" class="scope-x" aria-label="Remove scope ${esc(label)}">${icon("close")}</button>` : ""}</span>`;
