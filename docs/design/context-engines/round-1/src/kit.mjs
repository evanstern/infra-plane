// What every option shares with the confirmed product mock-up. The shell pieces, the icons, the
// state table and the small components are imported from docs/design/product/confirmed/src, not
// copied, so the frame here is the confirmed frame. This file adds only what the round proposes:
// two icons, three state families and a few helpers.
import { icon, PATHS } from "../../../product/confirmed/src/icons.mjs";
import * as P from "../../../product/confirmed/src/parts.mjs";
import { findState as findBuilt } from "../../../product/confirmed/src/states.mjs";

export { icon };
export const { esc, uid, actor, card, crumbs, pageHead, kbd, diffView, entityHeader, EFFECT } = P;

// ---- Proposed icons (Lucide drawings: library, arrow-up-right, folder-git-2 simplified) ----------
PATHS.engine = '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>';
PATHS.external = '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>';
PATHS.repo =
  '<path d="M4 20V5a2 2 0 0 1 2-2h14v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14"/><path d="M9 7h6"/>';

// ---- Proposed state families -----------------------------------------------------------------------
const e = (family, state, ic, hue, rung, extra = {}) => ({
  family,
  state,
  label: extra.label ?? state,
  icon: ic,
  hue,
  rung,
  dashed: extra.dashed === true,
});
/** Proposed by this round. Shape and rungs follow packages/ui/src/lib/states.ts. */
export const PROPOSED = [
  e("Engine", "reachable", "Circle:filled", "ok", "mid"),
  e("Engine", "slow", "Clock", "info", "mid"),
  e("Engine", "unreachable", "CircleX:filled", "danger", "solid"),
  e("Engine", "not-searched", "CircleDashed", "neutral", "pale", { label: "not searched yet" }),
  e("Sync", "synced", "CircleCheck:ring", "ok", "mid"),
  e("Sync", "behind", "History", "stale", "pale"),
  e("Sync", "failed", "CircleX:filled", "danger", "solid"),
  e("Capability", "reported", "CircleCheck:ring", "ok", "mid"),
  e("Capability", "partial", "HalfCircle", "info", "mid", { label: "in part" }),
  e("Capability", "not-reported", "CircleMinus", "neutral", "pale", { label: "not reported" }),
  e("Capability", "unknown", "CircleHelp", "unknown", "pale", { dashed: true }),
];
const local = new Map(PROPOSED.map((s) => [`${s.family}:${s.state}`, s]));
export const findState = (family, state) =>
  local.get(`${family}:${state}`) ?? findBuilt(family, state);

/** The confirmed pill, with this round's proposed families added to the lookup. */
export function pill(family, state, opts = {}) {
  const s = findState(family, state);
  const attrs = `data-family="${family}" data-state="${state}" data-hue="${s.hue}" data-rung="${s.rung}"${s.dashed ? " data-dashed" : ""}`;
  const text = `${opts.count !== undefined ? `${opts.count} ` : ""}${opts.label ?? s.label}${opts.detail ? `: ${esc(opts.detail)}` : ""}`;
  if (opts.compact) {
    const name = `${opts.name ?? family}: ${text}`;
    return `<span class="pill compact" ${attrs} role="img" aria-label="${esc(name)}" title="${esc(name)}">${icon(s.icon)}</span>`;
  }
  return `<span class="pill" ${attrs}>${icon(s.icon)}${text}</span>`;
}
export const flag = (f, opts = {}) => pill(f[0], f[1], { detail: f[2], ...opts });

// ---- Links: a fragment that names an element of this page, and nothing else -----------------------
/** A link to a screen (or to a section of one) of this mock-up. */
export const to = (id, label, cls = "", attrs = "") =>
  `<a href="#${id}"${cls ? ` class="${cls}"` : ""}${attrs ? ` ${attrs}` : ""}>${label}</a>`;
/** A link the mock-up does not follow. */
export const inert = (label, cls = "") =>
  `<a href="#" data-inert${cls ? ` class="${cls}"` : ""}>${label}</a>`;

/** The mark of an effect class (SPEC §11.7). `read` has none. */
export const fx = (k) =>
  EFFECT[k].note
    ? `<span class="fx" data-effect="${k}">${icon(EFFECT[k].icon)}${EFFECT[k].note}</span>`
    : "";
/** A button that changes something: it carries the mark and opens the plan page. */
export const planBtn = (label, target = "plan", cls = "btn") =>
  `<a class="${cls} plan-btn" href="#${target}">${label}${fx("change")}</a>`;
export const askBtn = (label) =>
  `<button type="button" class="btn" data-action="open-panel">${icon("sparkles")}${label}</button>`;

export const mono = (s) => `<span class="mono">${esc(s)}</span>`;
/** Where a value comes from: the file, the environment, an edit in the app, or the adapter's default. */
export const origin = (k) =>
  `<span class="origin" data-origin="${k}">${{ file: "file", env: "environment", app: "in app", default: "default", adapter: "adapter" }[k]}</span>`;
