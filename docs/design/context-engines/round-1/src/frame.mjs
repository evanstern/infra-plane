// The confirmed frame, unchanged: header, top bar, Estate tree, assistant panel. An option passes
// in only what it adds to the tree, and the "Here I can" set of each of its views.
import { skip, themeToggle, wordmark } from "../../../product/confirmed/src/shell.mjs";
import * as D from "./fixture.mjs";
import { actor, crumbs, esc, flag, fx, icon, inert, kbd, pill } from "./kit.mjs";

// ---- Top bar -----------------------------------------------------------------------------------------
const NAV = [
  ["Inbox", "inbox", "bell", 8, "items need you"],
  ["Estate", "estate", "realm"],
  ["Plans", "plans", "plan", 3, "plans wait for approval"],
  ["Timeline", "timeline", "timeline"],
  ["Agents", "agents", "run", 1, "run waits for you"],
];
const counted = (label, count, what) =>
  count
    ? `<span aria-hidden="true">${label} <span class="n mono">${count}</span></span><span class="sr-only">${label}, ${count} ${what}</span>`
    : `<span>${label}</span>`;
const navLink =
  (home) =>
  ([label, key, ic, count, what]) => {
    const target = key === "estate" ? home : key === "plans" ? "plan" : "";
    const body = `${icon(ic)}<span class="nav-l">${counted(label, count, what)}</span>`;
    return target
      ? `<a href="#${target}" data-navkey="${key}">${body}</a>`
      : `<a href="#" data-inert data-navkey="${key}">${body}</a>`;
  };
const nav = (home) =>
  `<nav class="b-nav h-nav" aria-label="Main">${NAV.map(navLink(home)).join("")}<details class="menu nav-menu"><summary>${icon("menu")}<span>More</span><span class="sr-only">: Estate, Plans, Timeline, Agents</span>${icon("chevronDown")}</summary><div class="menu-pop"><ul>${NAV.slice(
    1,
  )
    .map((n) => `<li>${navLink(home)(n)}</li>`)
    .join("")}</ul></div></details></nav>`;
const userMenu = (settingsLink) =>
  `<details class="menu"><summary aria-label="Account and admin: ${D.OPERATOR}">${actor(["operator", D.OPERATOR])}${icon("chevronDown")}</summary><div class="menu-pop"><p class="menu-h">Admin</p><ul>${["Audit", "Policy", "Secrets", "Agent keys"].map((l) => `<li>${inert(l)}</li>`).join("")}<li>${settingsLink}</li></ul><hr><ul><li>${inert("Sign out")}</li></ul></div></details>`;
const assistantButton = `<button type="button" class="btn assistant-btn" data-action="toggle-panel" aria-expanded="false" aria-controls="assistant">${icon("sparkles")}<span class="ab-text">Assistant</span>${kbd("Ctrl J")}</button>`;

// ---- Estate tree -------------------------------------------------------------------------------------
function treeFlags(flags, name) {
  if (!flags?.length) return "";
  const [top, ...rest] = flags;
  return `<span class="tree-flags">${flag(top, { compact: true, name })}${rest.length ? `<span class="mono tree-more" aria-label="and ${rest.length} more">+${rest.length}</span>` : ""}</span>`;
}
/** One row. `href` is a screen of the mock-up; a row without one is drawn but not followed. */
export function treeRow({
  kind,
  name,
  depth,
  href,
  flags,
  state = "",
  mark = "",
  children = "",
  group = false,
}) {
  const toggle = children
    ? `<button type="button" class="tree-toggle" data-action="tree-toggle" aria-expanded="true" aria-label="Collapse ${name}">${icon("chevronDown")}</button>`
    : `<span class="tree-toggle" aria-hidden="true"></span>`;
  const label = `${icon(kind)}<span class="${group ? "tree-name tree-group-name" : "mono tree-name"}">${name}</span>${mark}`;
  const attrs = `class="tree-link" title="${name}"`;
  const link = href
    ? `<a href="#${href}" data-tree="${href}" ${attrs}>${label}</a>`
    : `<a href="#" data-inert ${attrs}>${label}</a>`;
  return `<li><div class="tree-row" style="--depth:${depth}">${toggle}${link}${state}${treeFlags(flags, name)}</div>${children ? `<ul>${children}</ul>` : ""}</li>`;
}

/**
 * The estate tree of the confirmed design. `opts.service` decorates a service row (option C's
 * engine mark and link); `opts.groups` adds groups under the realm, beside the shares.
 */
export function tree(home, opts = {}) {
  const vms = D.VMS.map((v) => {
    const kids = v.services
      .map((s) =>
        treeRow({
          kind: "stack",
          name: s,
          depth: 3,
          flags: D.SERVICES[s].flags,
          ...(opts.service?.(s) ?? {}),
        }),
      )
      .join("");
    const flags = v.services
      .flatMap((s) => D.SERVICES[s].flags)
      .filter((f, i, a) => a.findIndex((x) => x[0] === f[0] && x[1] === f[1]) === i);
    return treeRow({
      kind: "vm",
      name: v.name,
      depth: 2,
      flags,
      state: v.state === "stopped" ? pill("VM", "stopped", { compact: true, name: v.name }) : "",
      children: kids,
    });
  }).join("");
  const share = treeRow({ kind: "share", name: "share-example-01", depth: 2 });
  const node = treeRow({ kind: "host", name: D.NODE.name, depth: 1, children: vms + share });
  const realm = treeRow({
    kind: "realm",
    name: D.REALM,
    depth: 0,
    href: home,
    children: node + (opts.groups ?? ""),
  });
  return `<nav class="tree" id="tree" aria-label="Estate tree"><div class="tree-head"><h2>Estate</h2><button type="button" class="btn icon ghost tree-close" data-action="toggle-tree" aria-label="Close the estate tree">${icon("close")}</button></div><ul class="tree-list">${realm}</ul><p class="tree-note muted">${opts.note ?? "A flag is the entity's top inbox item; the number counts the rest."}</p></nav>`;
}

/** The breadcrumb row of an Estate page, with the Tree button for where the tree is a drawer. */
export const treeBar = (items) =>
  `<div class="tree-bar"><button type="button" class="btn tree-bar-btn" data-action="toggle-tree" aria-expanded="false" aria-controls="tree">${icon("tree")}Tree</button>${items.length ? crumbs(items) : ""}</div>`;

// ---- Assistant panel -----------------------------------------------------------------------------------
/**
 * `profiles`: { key: { id, icon, label, tools, suggestions: [[label, effect]], limit } }. The panel
 * is drawn in its empty state, which is where "Here I can" shows (SPEC §11.4).
 */
export function panel(profiles) {
  const sets = Object.entries(profiles)
    .map(([k, h]) => {
      const chips = h.suggestions
        .map(
          ([label, effect]) =>
            `<li><button type="button" class="prompt-chip" data-effect="${effect}"><span class="pc-label">${esc(label)}</span>${fx(effect) || `<span class="sr-only">read</span>`}</button></li>`,
        )
        .join("");
      return `<div class="here-set" data-here="${k}"><ul class="prompt-list" aria-label="Suggested prompts for ${esc(h.label)}">${chips}</ul>${h.limit ? `<p class="muted here-limit">${h.limit}</p>` : ""}<p class="muted here-profile">Profile <span class="mono">${h.id}</span></p></div>`;
    })
    .join("\n");
  const names = Object.entries(profiles)
    .map(
      ([k, h]) =>
        `<span class="ctxb-row" data-here="${k}"><span class="ctxb-ic">${icon(h.icon)}</span><span class="ctxb-name"><span class="sr-only">Looking at </span><span class="strong">${esc(h.label)}</span></span><span class="ctxb-count"><span class="sr-only">, </span>${h.tools} tools<span class="sr-only">. Tools here</span></span></span>`,
    )
    .join("");
  return `<aside class="panel" id="assistant" aria-labelledby="panel-h" tabindex="-1" hidden>
<header class="panel-head"><h2 id="panel-h">${icon("sparkles")}Assistant</h2><span class="grow"></span><button type="button" class="btn icon ghost" aria-label="New conversation" title="New conversation">${icon("plus")}</button><button type="button" class="btn ghost">${icon("expand")}<span class="ph-text">Open in Ask</span></button><button type="button" class="btn ghost pv-toggle"><span class="pv-ic" data-for-pv="docked">${icon("dock")}</span><span class="ph-text" aria-hidden="true">Docked</span></button><button type="button" class="btn icon ghost" data-action="toggle-panel" aria-label="Close the assistant" title="Close (Ctrl J)">${icon("close")}</button></header>
<div class="ctx-bar"><button type="button" class="ctxb-toggle" aria-expanded="false">${names}${icon("chevronDown", "ctxb-caret")}</button></div>
<div class="panel-scroll" role="region" aria-label="Assistant conversation" tabindex="0">
<section class="here" aria-labelledby="here-h"><h3 id="here-h">Here I can</h3><div>${sets}</div></section>
</div>
<div class="panel-dock"><form class="prompt"><div class="prompt-field"><label for="panel-q" class="sr-only">Ask the assistant</label><textarea id="panel-q" rows="2" maxlength="2000" placeholder="Ask about this view"></textarea></div><div class="prompt-bar"><span class="muted">Context follows the page</span><span class="grow"></span><button type="button" class="btn primary" aria-label="Ask">${icon("send")}</button></div></form></div>
</aside>`;
}

/** One screen. `tree`: the Estate tree shows beside it. `nav`: the top bar link it belongs to. */
export const view = (
  id,
  { here, tree: t = true, nav: n = "estate", title, anchors = [] },
  body,
) => ({
  id,
  here,
  tree: t,
  nav: n,
  title,
  anchors,
  html: `<section class="view" id="${id}" data-view="${id}"><div class="page${t ? "" : " wide-page"}">${body}</div></section>`,
});

/** The whole app: the confirmed shell around an option's screens. */
export function app({ home, views, treeHtml, profiles, settingsLink }) {
  return `<div class="app b-app c-app h-app" data-tree="closed" data-panel="closed" data-pv="docked">${skip}
<header class="topbar" role="banner"><button type="button" class="btn icon ghost tree-toggle-btn" data-action="toggle-tree" aria-expanded="false" aria-controls="tree" aria-label="Estate tree">${icon("tree")}</button><a href="#${home}" class="home-link" aria-label="infra-plane, home">${wordmark}</a><button type="button" class="cmd-field" aria-haspopup="dialog" aria-label="Open the command bar: go to, run or ask">${icon("search")}<span class="cf-text">Go to, run or ask</span>${kbd("Ctrl K")}</button>${nav(home)}<span class="grow"></span>${assistantButton}${themeToggle}${userMenu(settingsLink ?? inert("Settings"))}</header>
<div class="h-body">
${treeHtml}
<div class="scrim tree-scrim" data-action="toggle-tree" hidden></div>
<main id="main" tabindex="-1">
${views.map((v) => v.html).join("\n")}
</main>
${panel(profiles)}
</div>
</div>`;
}
