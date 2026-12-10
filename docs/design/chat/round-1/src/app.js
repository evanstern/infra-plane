(() => {
  const root = document.documentElement;
  const OPT = root.dataset.option;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const panel = () => $(`.state-panel[data-state="${root.dataset.state}"]`);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let opener = null;

  // ---- Controls: state, theme, width (also settable by query) ----
  function syncUrl() {
    const q = new URLSearchParams(location.search);
    q.set("state", root.dataset.state);
    q.set("theme", root.dataset.theme);
    q.set("width", root.dataset.width);
    try {
      history.replaceState(null, "", `?${q}`);
    } catch {
      // file:// may refuse; the controls still work.
    }
  }
  function syncButtons() {
    for (const b of $$("[data-set]")) {
      const [k, v] = b.dataset.set.split(":");
      b.setAttribute("aria-pressed", String(root.dataset[k] === v));
    }
    const dark = root.dataset.theme === "dark";
    for (const b of $$("[data-action='toggle-theme']")) {
      b.setAttribute(
        "aria-label",
        `Theme: ${root.dataset.theme}. Switch to ${dark ? "light" : "dark"}.`,
      );
      b.innerHTML = dark ? b.dataset.sun : b.dataset.moon;
    }
  }
  function setParam(k, v) {
    root.dataset[k] = v;
    syncButtons();
    syncUrl();
    opener = null;
    closeOverlays();
    hideCard();
    if (k === "state") enterState();
    else settle();
  }

  // ---- Scrolling ----
  function scroller() {
    return panel()?.querySelector(".conv-scroll");
  }
  function updateScrollBtn(sc) {
    const btn = sc?.parentElement.querySelector(".scroll-btn");
    if (!btn) return;
    btn.hidden = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
  }
  function settle() {
    requestAnimationFrame(() => {
      const sc = scroller();
      if (!sc) return;
      const turns = $$(".turn", sc);
      const last = turns.at(-1);
      sc.scrollTop = last && turns.length > 1 ? Math.max(0, last.offsetTop - 12) : 0;
      updateScrollBtn(sc);
    });
  }
  function enterState() {
    const p = panel();
    if (OPT === "b" && p) {
      const turns = $$(".pane-turn", p);
      select(p, turns.at(-1)?.dataset.turn ?? null);
    }
    settle();
  }

  // ---- B: selecting an answer's evidence ----
  function select(p, turn) {
    for (const t of $$(".pane-turn", p)) t.hidden = t.dataset.turn !== turn;
    for (const t of $$(".turn", p)) {
      const on = t.dataset.turn === turn;
      t.classList.toggle("is-selected", on);
      const l = t.querySelector(".evidence-link");
      if (l) l.setAttribute("aria-pressed", String(on));
    }
    p.dataset.selected = turn ?? "";
  }

  // ---- Highlighting a citation everywhere it appears (chip, row, pane) ----
  function highlight(p, turn, cite, from) {
    for (const e of $$(".is-hl", p)) e.classList.remove("is-hl");
    const els = $$(`[data-turn="${turn}"] [data-cite="${cite}"]`, p);
    for (const e of els) e.classList.add("is-hl");
    for (const e of els) {
      if (e === from || e.closest("[hidden]") || e.offsetParent === null) continue;
      e.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    }
  }

  // ---- Overlays: B drawer, C rail ----
  function layoutEl() {
    return panel()?.querySelector(".b-layout, .c-layout");
  }
  function overlayOpen(kind, open, focusTarget) {
    const l = layoutEl();
    if (!l) return;
    const attr = kind === "pane" ? "drawer" : "rail";
    l.dataset[attr] = open ? "open" : "closed";
    const scrim = $(".scrim", l);
    const narrowOverlay =
      getComputedStyle($(kind === "pane" ? ".pane" : ".rail", l)).position === "absolute";
    if (scrim) scrim.hidden = !(open && narrowOverlay);
    const t = $(kind === "pane" ? ".pane-toggle" : ".rail-toggle", l);
    if (t) t.setAttribute("aria-expanded", String(open));
    if (open && narrowOverlay) {
      (focusTarget ?? $(kind === "pane" ? ".pane-close" : ".rail-close", l))?.focus();
    } else if (!open && opener) {
      opener.focus();
      opener = null;
    }
  }
  function closeOverlays() {
    const l = layoutEl();
    if (!l) return;
    if (l.dataset.drawer === "open") overlayOpen("pane", false);
    if (l.dataset.rail === "open") overlayOpen("rail", false);
  }

  // ---- C: hover/focus card ----
  let pinned = null;
  let timer = 0;
  let current = null;
  function showCard(chipEl) {
    const p = chipEl.closest(".state-panel");
    const card = $(".hovercard", p);
    const tpl = chipEl.nextElementSibling;
    if (!card || !tpl?.matches("template.card-src")) return;
    card.innerHTML = tpl.innerHTML;
    card.hidden = false;
    current = chipEl;
    chipEl.setAttribute("aria-describedby", card.id);
    const pr = p.getBoundingClientRect();
    const cr = chipEl.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const left = Math.min(Math.max(8, cr.left - pr.left), pr.width - w - 8);
    let top = cr.bottom - pr.top + 6;
    if (top + h > pr.height - 8) top = Math.max(8, cr.top - pr.top - h - 6);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }
  function hideCard() {
    clearTimeout(timer);
    for (const c of $$(".hovercard")) c.hidden = true;
    current?.removeAttribute("aria-describedby");
    current = null;
    pinned = null;
  }
  const chipOf = (t) => t.closest?.(".chip");

  document.addEventListener("pointerover", (e) => {
    if (OPT !== "c") return;
    const c = chipOf(e.target);
    if (c && !pinned) {
      clearTimeout(timer);
      timer = setTimeout(() => showCard(c), 150);
    } else if (e.target.closest?.(".hovercard")) clearTimeout(timer);
  });
  document.addEventListener("pointerout", (e) => {
    if (OPT !== "c" || pinned) return;
    if (chipOf(e.target) || e.target.closest?.(".hovercard")) {
      clearTimeout(timer);
      if (e.relatedTarget?.closest?.(".hovercard") || chipOf(e.relatedTarget)) return;
      timer = setTimeout(hideCard, 100);
    }
  });
  document.addEventListener("focusin", (e) => {
    if (OPT !== "c") return;
    const c = chipOf(e.target);
    if (c) {
      if (pinned && pinned !== c) pinned = null;
      showCard(c);
    } else if (!e.target.closest?.(".hovercard")) hideCard();
  });
  document.addEventListener("focusout", (e) => {
    if (OPT === "c" && chipOf(e.target) && !pinned) hideCard();
  });

  // ---- Clicks (delegated) ----
  document.addEventListener("click", (e) => {
    const t = e.target;
    const set = t.closest("[data-set]");
    if (set) {
      const [k, v] = set.dataset.set.split(":");
      setParam(k, v);
      return;
    }
    const act = t.closest("[data-action]")?.dataset.action;
    if (act === "toggle-theme")
      return setParam("theme", root.dataset.theme === "dark" ? "light" : "dark");
    if (act === "toggle-nav") {
      const nav = $(".app-nav");
      const open = nav.classList.toggle("open");
      t.closest("[data-action]").setAttribute("aria-expanded", String(open));
      return;
    }
    if (act === "scroll-bottom") {
      const sc = scroller();
      sc?.scrollTo({ top: sc.scrollHeight, behavior: reduced ? "auto" : "smooth" });
      return;
    }
    if (act === "toggle-pane") {
      const l = layoutEl();
      const open = l.dataset.drawer !== "open";
      if (open) opener = t.closest("[data-action]");
      return overlayOpen("pane", open);
    }
    if (act === "toggle-rail") {
      const l = layoutEl();
      const open = l.dataset.rail !== "open";
      if (open) opener = t.closest("[data-action]");
      return overlayOpen("rail", open);
    }
    if (act === "close-overlay") {
      const l = layoutEl();
      if (l?.dataset.drawer === "open") overlayOpen("pane", false);
      if (l?.dataset.rail === "open") overlayOpen("rail", false);
      return;
    }
    if (act === "select-turn") {
      const p = t.closest(".state-panel");
      const turn = t.closest(".turn").dataset.turn;
      select(p, turn);
      if (getComputedStyle($(".pane", p)).position === "absolute") {
        opener = t.closest("[data-action]");
        overlayOpen("pane", true);
      }
      return;
    }
    const trig = t.closest(".sources-trigger");
    if (trig) {
      const open = trig.getAttribute("aria-expanded") !== "true";
      trig.setAttribute("aria-expanded", String(open));
      document.getElementById(trig.getAttribute("aria-controls")).hidden = !open;
      return;
    }
    const chip = chipOf(t);
    if (chip) {
      const p = chip.closest(".state-panel");
      const turnEl = chip.closest(".turn");
      const turn = turnEl.dataset.turn;
      const cite = chip.dataset.cite;
      if (OPT === "a") {
        const trigA = $(".sources-trigger", turnEl);
        if (trigA?.getAttribute("aria-expanded") !== "true") trigA?.click();
        highlight(p, turn, cite, chip);
      } else if (OPT === "b") {
        select(p, turn);
        if (getComputedStyle($(".pane", p)).position === "absolute") {
          opener = chip;
          overlayOpen("pane", true);
        }
        highlight(p, turn, cite, chip);
      } else if (OPT === "c") {
        if (pinned === chip) hideCard();
        else {
          showCard(chip);
          pinned = chip;
        }
      }
      return;
    }
    const row = t.closest(".cite-row");
    if (row) {
      const p = row.closest(".state-panel");
      const turn = (row.closest(".pane-turn") ?? row.closest(".turn")).dataset.turn;
      highlight(p, turn, row.dataset.cite, row);
      return;
    }
    if (t.closest("a[href='#']")) e.preventDefault();
    if (OPT === "c" && pinned && !t.closest(".hovercard")) hideCard();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const had =
      !!current || layoutEl()?.dataset.drawer === "open" || layoutEl()?.dataset.rail === "open";
    const c = current;
    hideCard();
    closeOverlays();
    $(".app-nav")?.classList.remove("open");
    if (c && document.activeElement !== c) c.focus({ preventScroll: true });
    if (had) e.preventDefault();
  });
  document.addEventListener(
    "scroll",
    (e) => {
      const sc = e.target;
      if (sc.classList?.contains("conv-scroll")) {
        updateScrollBtn(sc);
        if (OPT === "c") hideCard();
      }
    },
    true,
  );
  document.addEventListener("submit", (e) => e.preventDefault());
  addEventListener("resize", () => {
    hideCard();
    settle();
  });

  // ---- Init ----
  for (const b of $$("[data-action='toggle-theme']")) {
    b.dataset.sun = $("#ic-sun").innerHTML;
    b.dataset.moon = $("#ic-moon").innerHTML;
  }
  syncButtons();
  syncUrl();
  enterState();
  if (document.fonts?.ready) document.fonts.ready.then(settle);
})();
