(() => {
  const root = document.documentElement;
  const OPT = root.dataset.option;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const app = $(".app");
  const main = $("#main");
  const ITEMS = $$("[data-evidence]")
    .map((e) => e.dataset.evidence)
    .filter(Boolean);

  // ---- State: screen, theme, width and (B) the selected inbox item; also settable by query ----
  function syncUrl() {
    const q = new URLSearchParams(location.search);
    q.set("screen", root.dataset.screen);
    q.set("theme", root.dataset.theme);
    q.set("width", root.dataset.width);
    if (root.dataset.item && root.dataset.screen === "home") q.set("item", root.dataset.item);
    else q.delete("item");
    try {
      history.replaceState(null, "", `?${q}`);
    } catch {
      // file:// may refuse; the controls still work.
    }
  }
  function sync() {
    const screen = root.dataset.screen;
    for (const b of $$("[data-set]")) {
      const [k, v] = b.dataset.set.split(":");
      b.setAttribute("aria-pressed", String(root.dataset[k] === v));
    }
    for (const a of $$("[data-nav]")) {
      if (a.dataset.nav.split(" ").includes(screen)) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    const dark = root.dataset.theme === "dark";
    for (const b of $$("[data-action='toggle-theme']")) {
      b.setAttribute(
        "aria-label",
        `Theme: ${root.dataset.theme}. Switch to ${dark ? "light" : "dark"}.`,
      );
      b.innerHTML = $(dark ? "#ic-sun" : "#ic-moon").innerHTML;
    }
    if (OPT === "b") {
      const item = root.dataset.item;
      for (const e of $$("[data-evidence]")) e.hidden = e.dataset.evidence !== item;
      for (const a of $$(".inbox-item")) {
        if (a.dataset.item === item) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      }
    }
    syncUrl();
  }
  function go(screen, item, focus) {
    closeAll();
    root.dataset.screen = screen;
    if (screen === "approve") root.dataset.item = "plan";
    else root.dataset.item = screen === "home" && ITEMS.includes(item) ? item : "";
    sync();
    main.scrollTop = 0;
    for (const s of $$(".inbox-detail, .conv-scroll")) s.scrollTop = 0;
    if (OPT === "c" && screen === "ask") return openCmd(true);
    if (!focus) return;
    const ev = root.dataset.item && $(`[data-evidence="${root.dataset.item}"] h2`);
    (ev || main).focus({ preventScroll: true });
  }
  function setParam(k, v) {
    closeAll();
    root.dataset[k] = v;
    sync();
  }

  // ---- Drawers: A's sidebar, C's tree, the Ask rail (overlays only on a narrow frame) ----
  const DRAWERS = {
    side: [".a-app", ".side", ".side-scrim", ".side-toggle"],
    tree: [".c-app", ".tree", ".tree-scrim", ".tree-toggle-btn"],
    rail: [".ask-layout", ".rail", ".ask-layout > .scrim", ".rail-toggle"],
  };
  function drawer(kind, open) {
    const [hostSel, panelSel, scrimSel, toggleSel] = DRAWERS[kind];
    const host = $(hostSel);
    if (!host) return;
    const was = host.dataset[kind] === "open";
    host.dataset[kind] = open ? "open" : "closed";
    const panel = $(panelSel);
    const overlay = getComputedStyle(panel).position === "absolute";
    $(scrimSel).hidden = !(open && overlay);
    const toggle = $(toggleSel);
    toggle?.setAttribute("aria-expanded", String(open));
    if (open && overlay) $("button, a", panel)?.focus();
    else if (was && !open && panel.contains(document.activeElement)) toggle?.focus();
  }
  const isOpen = (kind) => $(DRAWERS[kind][0])?.dataset[kind] === "open";

  // ---- C: command bar ----
  const cmd = $("#cmd");
  let cmdOpener = null;
  function cmdItems() {
    return $$(".cmd-list li:not([hidden]) .cmd-item", cmd).filter((e) => e.offsetParent !== null);
  }
  function filterCmd() {
    const q = $("#cmd-q").value.trim().toLowerCase();
    let shown = 0;
    for (const li of $$(".cmd-list li", cmd)) {
      if (li.hasAttribute("data-keep")) continue;
      li.hidden = q !== "" && !li.dataset.text.toLowerCase().includes(q);
      if (!li.hidden && li.offsetParent !== null) shown++;
    }
    for (const sec of $$(".cmd-list section", cmd))
      sec.hidden = !$$("li", sec).some((li) => !li.hidden);
    $(".cmd-empty", cmd).hidden = shown > 0;
    return shown;
  }
  function cmdMode(mode) {
    cmd.dataset.mode = mode;
    if (mode === "answer") $(".cmd-answer", cmd).focus({ preventScroll: true });
    else $("#cmd-q").focus();
  }
  function openCmd(answer) {
    if (!cmd) return;
    if (cmd.hidden) cmdOpener = document.activeElement;
    const onEntity = ["service", "ask"].includes(root.dataset.screen);
    cmd.dataset.scope = onEntity ? "entity" : "realm";
    cmd.hidden = false;
    $(".cmd-scrim").hidden = false;
    $("#cmd-q").value = answer ? $("#cmd-ask-text").textContent : "";
    filterCmd();
    cmdMode(answer ? "answer" : "list");
  }
  function closeCmd(user) {
    if (!cmd || cmd.hidden) return false;
    cmd.hidden = true;
    $(".cmd-scrim").hidden = true;
    hideCard();
    if (user) {
      // The Ask screen of C is the service page with the bar open: closing the bar leaves it.
      if (root.dataset.screen === "ask") {
        root.dataset.screen = "service";
        sync();
      }
      (cmdOpener?.isConnected && cmdOpener.offsetParent ? cmdOpener : $(".cmd-field"))?.focus();
    }
    cmdOpener = null;
    return true;
  }

  // ---- Citation card: opens on hover, and on click or Enter (pinned) ----
  const card = $("#hc");
  let pinned = null;
  let current = null;
  let timer = 0;
  function showCard(chip) {
    const tpl = chip.nextElementSibling;
    if (!card || !tpl?.matches("template.card-src")) return;
    card.innerHTML = tpl.innerHTML;
    card.hidden = false;
    current = chip;
    const pr = app.getBoundingClientRect();
    const cr = chip.getBoundingClientRect();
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
    if (card) card.hidden = true;
    current?.setAttribute("aria-expanded", "false");
    current = null;
    pinned = null;
  }
  const chipOf = (t) => t?.closest?.(".chip");
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch" || pinned) return;
    const c = chipOf(e.target);
    if (c) {
      clearTimeout(timer);
      timer = setTimeout(() => showCard(c), 150);
    } else if (e.target.closest?.(".hovercard")) clearTimeout(timer);
  });
  document.addEventListener("pointerout", (e) => {
    if (pinned) return;
    if (chipOf(e.target) || e.target.closest?.(".hovercard")) {
      clearTimeout(timer);
      if (e.relatedTarget?.closest?.(".hovercard") || chipOf(e.relatedTarget)) return;
      timer = setTimeout(hideCard, 120);
    }
  });

  function closeAll() {
    hideCard();
    closeCmd(false);
    for (const k of Object.keys(DRAWERS)) if (isOpen(k)) drawer(k, false);
    for (const d of $$("details.menu[open], details.reason[open]")) d.open = false;
  }

  // ---- C: entity tabs ----
  function selectTab(tab, focus) {
    for (const t of $$("[role='tab']", tab.parentElement)) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    }
    tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus) tab.focus();
  }

  // ---- Clicks (delegated) ----
  document.addEventListener("click", (e) => {
    const t = e.target;
    const set = t.closest("[data-set]");
    if (set) {
      const [k, v] = set.dataset.set.split(":");
      if (k === "screen") go(v, "", false);
      else setParam(k, v);
      return;
    }
    const chip = chipOf(t);
    if (chip) {
      if (pinned === chip) return hideCard();
      hideCard();
      showCard(chip);
      pinned = chip;
      chip.setAttribute("aria-expanded", "true");
      return;
    }
    if (pinned && !t.closest(".hovercard")) hideCard();
    const link = t.closest("a[data-go]");
    if (link) {
      e.preventDefault();
      go(link.dataset.go, link.dataset.item ?? "", true);
      return;
    }
    if (t.closest("a[data-inert]")) return e.preventDefault();
    const el = t.closest("[data-action]");
    const act = el?.dataset.action;
    if (act === "toggle-theme")
      return setParam("theme", root.dataset.theme === "dark" ? "light" : "dark");
    if (act === "toggle-side") return drawer("side", !isOpen("side"));
    if (act === "toggle-tree") return drawer("tree", !isOpen("tree"));
    if (act === "toggle-rail") return drawer("rail", !isOpen("rail"));
    if (act === "open-cmd") return openCmd(false);
    if (act === "close-cmd") return closeCmd(true);
    if (act === "cmd-ask") return cmdMode("answer");
    if (act === "cmd-list") return cmdMode("list");
    if (act === "tree-toggle") {
      const open = el.getAttribute("aria-expanded") !== "true";
      el.setAttribute("aria-expanded", String(open));
      el.setAttribute(
        "aria-label",
        el.getAttribute("aria-label").replace(/^\S+/, open ? "Collapse" : "Expand"),
      );
      el.closest("li").querySelector(":scope > ul").hidden = !open;
      return;
    }
    if (t.closest(".scope-x") && t.closest(".cmd")) {
      cmd.dataset.scope = "realm";
      $("#cmd-q").focus();
      return;
    }
    const tab = t.closest("[role='tab']");
    if (tab) return selectTab(tab, false);
    const openTab = t.closest("[data-open-tab]");
    if (openTab) return selectTab($(`[data-tab="${openTab.dataset.openTab}"]`), true);
    for (const d of $$("details.menu[open], details.reason[open]"))
      if (!d.contains(t)) d.open = false;
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "cmd-q") {
      if (cmd.dataset.mode !== "list") cmd.dataset.mode = "list";
      filterCmd();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (OPT === "c" && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (cmd.hidden) openCmd(false);
      else closeCmd(true);
      return;
    }
    if (e.key === "Escape") {
      if (current) {
        const c = current;
        hideCard();
        c.focus({ preventScroll: true });
      } else if (closeCmd(true)) {
        // closed
      } else {
        const open = $("details.menu[open], details.reason[open]");
        if (open) {
          open.open = false;
          $("summary", open).focus();
        } else for (const k of Object.keys(DRAWERS)) if (isOpen(k)) drawer(k, false);
      }
      return;
    }
    const tab = e.target.closest?.("[role='tab']");
    if (tab && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      const tabs = $$("[role='tab']", tab.parentElement);
      const i = tabs.indexOf(tab);
      const n =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? tabs.length - 1
            : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      e.preventDefault();
      selectTab(tabs[n], true);
      return;
    }
    if (!cmd || cmd.hidden || !cmd.contains(e.target)) return;
    const input = $("#cmd-q");
    if (cmd.dataset.mode === "list" && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const items = [input, ...cmdItems()];
      const i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    } else if (e.key === "Enter" && e.target === input) {
      e.preventDefault();
      const q = input.value.trim();
      const first = q && !q.endsWith("?") && filterCmd() > 0 ? cmdItems()[1] : null;
      if (first) first.click();
      else cmdMode("answer");
    } else if (e.key === "Tab") {
      const f = $$("button, a[href], input", cmd).filter((x) => x.offsetParent !== null);
      const first = f[0];
      const last = f.at(-1);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === cmd)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  document.addEventListener("submit", (e) => e.preventDefault());
  document.addEventListener("scroll", () => !pinned && hideCard(), true);
  addEventListener("resize", () => {
    hideCard();
    for (const k of Object.keys(DRAWERS)) if (isOpen(k)) drawer(k, false);
  });

  // ---- Init ----
  sync();
  if (OPT === "c" && root.dataset.screen === "ask") openCmd(true);
})();
