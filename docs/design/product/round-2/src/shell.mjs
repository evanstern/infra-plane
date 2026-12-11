// Pieces of the app shell that all three options share: wordmark, theme toggle, skip link.
import { icon } from "./parts.mjs";

const mark = `<svg viewBox="0 0 28 24" aria-hidden="true"><path d="M7 3 H25 L19 11 H1 Z" style="fill: var(--brand-1)"/><path d="M10 13 H27 L21 21 H4 Z" style="fill: var(--brand-2)"/></svg>`;

export const wordmark = `<span class="wordmark" role="img" aria-label="infra-plane">${mark}<span aria-hidden="true">infra-plane</span></span>`;
export const skip = `<a class="skip" href="#main">Skip to content</a>`;
export const themeToggle = `<button type="button" class="btn icon ghost" data-action="toggle-theme"></button>`;
export const hoverCard = `<div class="hovercard" id="hc" role="dialog" aria-label="Citation" hidden></div>`;

/** One screen of the mock-up. `screens` lists the screen keys that show this panel. */
export const screen = (screens, body, cls = "") =>
  `<section class="screen${cls ? ` ${cls}` : ""}" data-screen="${screens}">${body}</section>`;

export const page = (body, cls = "") => `<div class="page${cls ? ` ${cls}` : ""}">${body}</div>`;

export const shellIcons = { sun: icon("sun"), moon: icon("moon") };
