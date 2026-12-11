(() => {
  const root = document.documentElement;
  const { parse, TABS } = window.IP;
  let S = window.IP.S;
  const META = JSON.parse(document.getElementById("here-meta").textContent);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const app = $(".app");
  const frame = $(".frame");
  const main = $("#main");
  const panel = $("#assistant");
  const TURN_CTX = {
    in: "inbox",
    ic: "item-incident",
    cv: "coverage",
    sv: "service",
    rp: "report",
    pl: "plan",
    tl: "timeline",
    rn: "run",
  };
  const CTX_SCREEN = {
    inbox: ["inbox", ""],
    "item-incident": ["inbox", "incident"],
    coverage: ["coverage", ""],
    service: ["service", ""],
    report: ["backups", ""],
    plan: ["plan", ""],
    timeline: ["timeline", ""],
    run: ["run", ""],
  };
  let playing = null;
  let playTimer = 0;
  let written = null;
  // How the next panel render places the conversation: "keep" where the reader is, "turn" at the
  // start of the newest turn, "nav" after a page change (the end, if the reader was at the end),
  // "load" for a fresh fragment.
  let scrollMode = "load";
  const sc = $("#panel-scroll");
  const hereStore = $("#here-store").content;

  // ---- Derived state ----
  const ctxKey = () =>
    S.screen === "inbox"
      ? S.item
        ? `item-${S.item}`
        : "inbox"
      : S.screen === "service"
        ? S.tab === "overview"
          ? "service"
          : `service-${S.tab}`
        : S.screen === "backups"
          ? "report"
          : S.screen;
  const ctxTpl = (k) => document.getElementById(`ctx-${k}`);
  const hereKey = () => ctxTpl(ctxKey())?.dataset.here ?? "";
  const turnCtx = (id) => TURN_CTX[id.slice(0, 2)] ?? "";
  const hereOf = (ctx) => ctxTpl(ctx)?.dataset.here ?? "";
  const isSheet = () => frame.offsetWidth < 700;
  // Under 1000 px the panel cannot push the page: it lies over it whatever the mode, and stays open.
  const isOver = () => frame.offsetWidth < 1000;
  // A view action (a ui intent) sets a flag on the page; each has its own undo.
  const FLAGS = {
    grouped: [() => S.grouped, (v) => (S.grouped = v)],
    filtered: [() => S.filtered, (v) => (S.filtered = v)],
    highlight: [() => S.highlight, (v) => (S.highlight = v)],
    tab: [
      () => S.screen === "service" && S.tab === "backups",
      (v) => (S.tab = v ? "backups" : "overview"),
    ],
  };
  const flagOn = (f) => FLAGS[f]?.[0]() ?? false;
  const setFlag = (f, v) => FLAGS[f]?.[1](v);
  const tplOf = (id) => document.getElementById(`turn-${id}`);
  const onAsk = () => S.screen === "ask";

  function normalise() {
    if (
      !["inbox", "coverage", "service", "backups", "plan", "timeline", "run", "ask"].includes(
        S.screen,
      )
    )
      S.screen = "inbox";
    if (S.screen !== "inbox") S.item = "";
    if (S.screen !== "service") S.tab = "overview";
    if (S.screen !== "coverage") S.highlight = false;
    if (!S.panel) S.min = false;
    S.drop = [...new Set(S.drop)].filter(
      (d) => d === "view" || (d === "sel" && ctxKey().startsWith("item-")),
    );
    if (onAsk()) {
      S.panel = false;
      S.special = "";
      if (!S.conv.length) S.conv = ["ic1"];
    } else if (S.alias && !S.conv.length) {
      const m = META[hereKey()];
      if (m) S.conv = [m[S.alias === "stub" ? "stub" : "primary"]];
    }
    S.alias = "";
  }

  function fragment() {
    const t = [S.screen];
    if (S.item) t.push(S.item);
    if (S.screen === "service" && S.tab !== "overview") t.push(S.tab);
    if (S.panel) t.push("panel");
    if (S.special) t.push(S.special);
    const m = META[hereKey()];
    if (onAsk()) {
      if (S.conv.join() !== "ic1") t.push(...S.conv);
    } else if (S.conv.length === 1 && m && S.conv[0] === m.primary) t.push("answered");
    else if (S.conv.length === 1 && m && S.conv[0] === m.stub) t.push("stub");
    else t.push(...S.conv);
    if (S.grouped) t.push("grouped");
    if (S.filtered) t.push("filtered");
    if (S.highlight) t.push("highlight");
    if (S.rec) t.push(S.rec);
    for (const k of ["raw", "ok", "no"]) for (const n of S[k]) t.push(k + n);
    if (S.min) t.push("min");
    if (S.tools && S.panel) t.push("tools");
    for (const d of S.drop) t.push(`no${d}`);
    if (S.pv === "overlay") t.push("overlay");
    if (S.theme === "dark") t.push("dark");
    if (S.width !== "wide") t.push(S.width);
    return t.join("-");
  }
  function syncUrl() {
    const f = fragment();
    written = f;
    if (location.hash.slice(1) === f) return;
    try {
      history.replaceState(null, "", `#${f}`);
    } catch {
      try {
        location.hash = f;
      } catch {
        // A sandboxed viewer may refuse both; the controls still work.
      }
    }
  }

  // ---- Conversation rendering (panel and the Ask screen share it) ----
  function turnNode(id, streaming) {
    const tpl = document.getElementById(`turn-${id}`);
    if (!tpl) return null;
    const n = tpl.content.firstElementChild.cloneNode(true);
    if (streaming) n.classList.add("is-streaming");
    return n;
  }
  function marker(ctx) {
    const p = document.createElement("p");
    p.className = "ctx-marker";
    p.innerHTML = `<span>Now looking at: <span class="strong"></span></span>`;
    p.querySelector(".strong").textContent = ctxTpl(ctx)?.dataset.label ?? "the whole realm";
    return p;
  }
  const hereSet = (hk) => {
    const n = hereStore.querySelector(`.here-set[data-here="${hk}"]`)?.cloneNode(true);
    n?.removeAttribute("hidden");
    return n;
  };
  const viewIcon = (ctx) =>
    ctxTpl(ctx)?.content.querySelector(".ctx-chip .ic")?.cloneNode(true) ?? null;
  // The name the context bar shows: the view, and the incident when its own profile is in use.
  const viewName = (ctx) => {
    const first =
      ctxTpl(ctx)?.content.querySelector(".ctx-chip .cc-label")?.textContent ?? "whole realm";
    return hereOf(ctx) === "incident" ? `${first} · the incident` : first;
  };
  // After a page change the conversation gains this card at its end: the new view and its
  // suggested prompts, where the reader is. The conversation itself is never cleared.
  function nowCard(ctx) {
    const sec = document.createElement("section");
    sec.className = "now-card";
    const label = ctxTpl(ctx)?.dataset.label ?? "the whole realm";
    sec.setAttribute("aria-label", `Now looking at ${label}`);
    sec.innerHTML = `<p class="now-h"><span class="now-ic"></span><span>Now looking at <span class="strong"></span></span></p>`;
    const ic = viewIcon(ctx);
    if (ic) $(".now-ic", sec).append(ic);
    $(".strong", sec).textContent = label;
    const set = hereSet(hereOf(ctx));
    if (set) sec.append(set);
    return sec;
  }
  // A cloned turn takes the state the fragment holds: view actions, plan blocks, the confirmation.
  function decorate(host) {
    for (const v of $$(".view-act", host)) v.dataset.on = String(flagOn(v.dataset.flag));
    for (const b of $$(".plan-blk", host)) {
      const n = b.dataset.plan;
      const raw = $(".plan-raw", b);
      const opened = S.raw.includes(n);
      if (raw) raw.open = opened;
      b.dataset.raw = String(opened);
      b.dataset.decided = S.ok.includes(n) ? "ok" : S.no.includes(n) ? "no" : "";
      const ap = $("[data-action='plan-approve']", b);
      if (ap) ap.disabled = !opened;
    }
  }
  function renderConv(host, { trailing, streamId }) {
    host.textContent = "";
    let prev = "";
    for (const id of S.conv) {
      const c = turnCtx(id);
      if (c && prev && hereOf(c) !== hereOf(prev)) host.append(marker(c));
      const n = turnNode(id, false);
      if (n) host.append(n);
      if (c) prev = c;
    }
    if (trailing && prev && hereOf(prev) !== hereKey()) host.append(nowCard(ctxKey()));
    if (streamId) {
      const n = turnNode(streamId, true);
      if (n) host.append(n);
    }
    decorate(host);
    return host.lastElementChild;
  }

  function renderPanel() {
    const open = S.panel && !onAsk();
    const wasHidden = panel.hidden;
    // On a narrow screen the sheet can be minimised to a bar above the tab bar (C3).
    const min = open && S.min && isSheet();
    panel.hidden = !open || min;
    const bar = $("#panel-bar");
    bar.hidden = !min;
    app.dataset.sheet = min ? "min" : open && isSheet() ? "full" : "";
    if (min) {
      const hkb = hereKey();
      $("#pbar-ctx").textContent = `· ${META[hkb]?.label ?? "whole realm"}`;
      const id = [...S.conv].reverse().find((t) => flagOn(tplOf(t)?.dataset.effect));
      const done = id ? tplOf(id).dataset : null;
      $("#pbar-msg").textContent = done ? done.done : "";
      const undo = $("#pbar-undo");
      undo.hidden = !done;
      undo.dataset.flag = done ? done.effect : "";
      $(".pbar-open", bar).setAttribute(
        "aria-label",
        `Open the assistant, looking at ${META[hkb]?.label ?? "the whole realm"}`,
      );
    }
    app.dataset.panel = open ? "open" : "closed";
    app.dataset.pv = S.pv;
    for (const b of $$("[data-action='toggle-panel']")) {
      b.setAttribute("aria-expanded", String(open));
      b.toggleAttribute("disabled", onAsk());
      b.title = onAsk() ? "The assistant is open full screen on Ask" : "";
    }
    if (!open || min) return;
    if (isSheet()) {
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "true");
    } else {
      panel.removeAttribute("role");
      panel.removeAttribute("aria-modal");
    }
    const key = ctxKey();
    const hk = hereKey();
    // Where the reader is, before anything in the panel changes size.
    const wasEnd = !wasHidden && atEnd();
    const keepTop = sc.scrollTop;
    const offline = S.special === "offline";
    const streamId = playing ?? (S.special === "streaming" ? META[hk]?.primary : null);
    // The mode toggle in the header says the current mode and what it switches to.
    const docked = S.pv === "docked";
    const pvb = $("#pv-toggle");
    pvb.setAttribute(
      "aria-label",
      docked
        ? "Panel is docked beside the page. Switch to overlay."
        : "Panel is an overlay on the page. Switch to docked.",
    );
    pvb.title = docked
      ? "Docked beside the page. Switch to overlay."
      : "Overlay on the page. Switch to docked.";
    $("#pv-text").textContent = docked ? "Docked" : "Overlay";
    // The context bar: the view and its tool count, pinned; it expands to "Tools here".
    const noView = S.drop.includes("view");
    const total = META[hk]?.tools ?? 0;
    $("#ctxb-ic").replaceChildren(...[viewIcon(key)].filter(Boolean));
    $("#ctxb-name").textContent = viewName(key);
    $("#ctxb-count").textContent = `${total} tools`;
    $("#ctxb-toggle").setAttribute("aria-expanded", String(S.tools));
    $("#ctxb-tools").hidden = !S.tools;
    for (const h of $$(".tools-set", panel)) h.hidden = h.dataset.here !== hk;
    $("#ctxb-ctx-text").textContent = noView
      ? "This view is left out of the context: questions go to the whole realm. The tools stay."
      : "This view is sent with each question, as ids.";
    $("#ctxb-ctx-btn").textContent = noView ? "Send this view again" : "Leave this view out";
    // The prompt field holds only what the bar does not say: the selection, or the fallback.
    const chips = $("#ctx-chips");
    chips.textContent = "";
    if (noView) chips.innerHTML = $("#ctx-realm-back").innerHTML;
    else if (!S.drop.includes("sel"))
      for (const c of $$(
        ".ctx-chip[data-selection]",
        ctxTpl(key)?.content ?? document.createElement("div"),
      ))
        chips.append(c.cloneNode(true));
    // An empty conversation opens with the view's suggestions.
    const empty = !S.conv.length && !streamId;
    $("#here").hidden = !empty;
    $("#here-body").replaceChildren(...(empty ? [hereSet(hk)].filter(Boolean) : []));
    const strip = $("#sug-strip");
    strip.replaceChildren(...$$(".prompt-chip", hereSet(hk) ?? document.createElement("div")));
    $(".panel-offline", panel).hidden = !offline;
    for (const b of $$(".prompt-chip, #panel-q, #panel-form button", panel)) b.disabled = offline;
    const ask = $("[data-action='open-in-ask']", panel);
    ask.setAttribute("aria-disabled", String(!S.conv.length));
    ask.title = S.conv.length ? "" : "Nothing to open yet: ask something first";
    const last = renderConv($("#panel-conv"), { trailing: true, streamId });
    const mode = wasHidden && scrollMode === "keep" ? "load" : scrollMode;
    scrollMode = "keep";
    const turnTop = () => {
      const t = $$(".turn", sc).at(-1);
      return t ? Math.max(0, t.offsetTop - 8) : 0;
    };
    const card = last?.classList.contains("now-card");
    // The end of the conversation; a card taller than the space shows from its heading.
    const toEnd = () => {
      sc.scrollTop = sc.scrollHeight;
      if (card) sc.scrollTop = Math.min(sc.scrollTop, Math.max(0, last.offsetTop - 8));
    };
    // A reader at the end stays at the end when the panel around the conversation changes size.
    const follow =
      mode === "load"
        ? card
        : mode === "nav"
          ? wasEnd || wasHidden
          : mode === "keep" && wasEnd && S.conv.length > 0;
    if (!last) sc.scrollTop = 0;
    else if (follow) toEnd();
    else if (mode === "turn" || mode === "load") sc.scrollTop = turnTop();
    else sc.scrollTop = keepTop;
    updateEnd();
    // The slot above the prompt field may have just gone; a reader sent to the end stays there.
    if (last && follow) toEnd();
  }
  // Above the prompt field: the view's suggestions while the reader is at the end of the
  // conversation, and the way back to the end otherwise. One fixed-height slot, so showing one or
  // the other never moves the conversation. It is left out while the "Now looking at" card, which
  // carries the same prompts, is the last thing in view.
  const atEnd = () => sc.scrollHeight - sc.scrollTop - sc.clientHeight < 24;
  function updateEnd() {
    const slot = $("#sug-slot");
    const end = atEnd();
    const card = !!$("#panel-conv > .now-card:last-child");
    const busy = !!playing || S.special === "streaming";
    slot.hidden = !S.conv.length || busy || (end && card);
    slot.dataset.end = String(end);
  }
  sc.addEventListener("scroll", updateEnd, { passive: true });

  function renderAsk() {
    const host = $("#ask-conv");
    if (!onAsk()) {
      host.textContent = "";
      return;
    }
    $("#panel-conv").textContent = "";
    renderConv(host, { trailing: false });
    const first = S.conv[0];
    const ctx = turnCtx(first);
    $("#ask-title").textContent =
      document.getElementById(`turn-${first}`)?.dataset.q ?? "Conversation";
    $("#ask-meta").textContent =
      `Today, ${S.conv.length} ${S.conv.length === 1 ? "turn" : "turns"} · began in the panel`;
    const chips = document.getElementById(`ctxs-${ctx}`)?.innerHTML ?? $("#ctx-realm").innerHTML;
    $("#ask-ctx").innerHTML = chips;
    $("#ask-rail-ctx").innerHTML = chips;
    const [scr, item] = CTX_SCREEN[ctx] ?? ["inbox", ""];
    const back = $("#ask-back");
    back.href = `#${scr}${item ? `-${item}` : ""}-panel`;
    back.dataset.screen = scr;
    back.dataset.item = item;
  }

  // ---- Apply the state to the page ----
  function apply() {
    normalise();
    root.dataset.screen = S.screen;
    root.dataset.theme = S.theme;
    root.dataset.width = S.width;
    root.dataset.item = S.item;
    root.dataset.grouped = String(S.grouped);
    root.dataset.filtered = String(S.filtered);
    root.dataset.highlight = String(S.highlight);
    root.dataset.rec = S.rec;
    const snoozed = S.rec === "confirmed" ? 1 : 0;
    for (const c of $$("[data-count='inbox']")) c.textContent = String(8 - snoozed);
    for (const c of $$("[data-count='snoozed']")) c.textContent = String(snoozed);
    for (const c of $$("[data-count='later']")) c.textContent = String(1 - snoozed);
    const val = { theme: S.theme, width: S.width, panel: S.panel ? "open" : "closed" };
    for (const b of $$("[data-set]")) {
      const [k, v] = b.dataset.set.split(":");
      b.setAttribute("aria-pressed", String(val[k] === v));
      if (k === "panel") b.disabled = onAsk();
    }
    const scr = $("#rc-screen-sel");
    scr.value =
      S.screen === "inbox" && S.item === "incident"
        ? "inbox-incident"
        : S.screen === "service" && S.tab === "backups"
          ? "service-backups"
          : S.screen;
    if (scr.selectedIndex < 0) scr.value = S.screen;
    const ps = $("#rc-pstate-sel");
    const m = META[hereKey()];
    ps.disabled = onAsk();
    ps.value =
      S.special ||
      (!S.conv.length
        ? "empty"
        : S.conv.at(-1) === "refusal"
          ? "refusal"
          : m && S.conv.length === 1 && S.conv[0] === m.primary
            ? "answered"
            : m && S.conv.length === 1 && S.conv[0] === m.stub
              ? "stub"
              : "custom");
    for (const a of $$("[data-nav]")) {
      if (a.dataset.nav.split(" ").includes(S.screen)) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    // The collapsed top bar: the menu button shows the current page when it holds it.
    const cur = $(
      ".nav-menu .menu-pop a[aria-current='page'] .nav-l > [aria-hidden], .nav-menu .menu-pop a[aria-current='page'] .nav-l > span:only-child",
    );
    $("#nav-menu-cur").textContent = cur ? cur.textContent.replace(/\s*\d+$/, "") : "More";
    $(".nav-menu").dataset.current = String(!!cur);
    const dark = S.theme === "dark";
    for (const b of $$("[data-action='toggle-theme']")) {
      b.setAttribute("aria-label", `Theme: ${S.theme}. Switch to ${dark ? "light" : "dark"}.`);
      b.innerHTML = $(dark ? "#ic-sun" : "#ic-moon").innerHTML;
    }
    for (const e of $$("[data-evidence]")) e.hidden = e.dataset.evidence !== S.item;
    for (const a of $$(".inbox-item")) {
      if (a.dataset.item === S.item) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
    for (const t of $$(".tabs [role='tab']")) {
      const on = t.dataset.tab === S.tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
      if (on) $("#tab-menu-cur").textContent = t.firstChild.textContent;
    }
    for (const b of $$("[data-tab-pick]"))
      b.setAttribute("aria-checked", String(b.dataset.tabPick === S.tab));
    renderPanel();
    renderAsk();
    syncUrl();
  }

  // ---- Navigation ----
  function go(screen, sub, focus) {
    closeAll();
    stopPlay();
    // The sheet minimises to its bar on navigation, so the page it leads to is in view.
    if (S.panel && isSheet()) S.min = true;
    else if (S.panel && S.pv === "overlay" && !isOver()) S.panel = false;
    S.screen = screen;
    S.drop = [];
    scrollMode = "nav";
    S.item = screen === "inbox" ? (sub ?? "") : "";
    S.tab = screen === "service" && TABS.includes(sub) ? sub : "overview";
    S.special = "";
    apply();
    main.scrollTop = 0;
    for (const s of $$(".inbox-detail, .conv-scroll")) s.scrollTop = 0;
    // The bar is where the new view shows first: it flashes once (not under reduced motion).
    const bar = $("#ctx-bar");
    bar.dataset.changed = "false";
    void bar.offsetWidth;
    bar.dataset.changed = "true";
    if (S.panel && !S.min && S.conv.length)
      $("#panel-live").textContent =
        `Now looking at ${viewName(ctxKey())}. ${META[hereKey()]?.tools ?? 0} tools here.`;
    if (!focus) return;
    const ev = S.item && $(`[data-evidence="${S.item}"] h2`);
    (ev || main).focus({ preventScroll: true });
  }
  function set(k, v) {
    closeAll();
    if (k === "panel") return v === "open" ? openPanel() : closePanel(false);
    S[k] = v;
    apply();
  }

  // ---- Assistant panel ----
  let opener = null;
  function openPanel(from) {
    if (onAsk()) return;
    if (!S.panel) opener = from ?? document.activeElement;
    S.panel = true;
    S.min = false;
    apply();
    const target = isSheet() || S.special === "offline" ? panel : $("#panel-q");
    target.focus({ preventScroll: true });
  }
  function closePanel(user) {
    if (!S.panel) return false;
    stopPlay();
    if (isOpen("tree")) drawer("tree", false);
    const inside = panel.contains(document.activeElement);
    S.panel = false;
    if (S.special === "streaming") S.special = "";
    apply();
    if (user || inside)
      (opener?.isConnected && opener.offsetParent ? opener : $(".assistant-btn")).focus();
    opener = null;
    return true;
  }
  function stopPlay() {
    clearTimeout(playTimer);
    playing = null;
  }
  function play(id) {
    if (playing || S.special === "offline" || onAsk() || !document.getElementById(`turn-${id}`))
      return;
    if (!S.panel) openPanel();
    S.special = "";
    playing = id;
    scrollMode = "turn";
    renderPanel();
    $("#panel-live").textContent = "Answering";
    const quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
    playTimer = setTimeout(
      () => {
        playing = null;
        S.conv.push(id);
        scrollMode = "turn";
        const fx = tplOf(id).dataset.effect;
        if (fx) {
          setFlag(fx, true);
          // A view action happens on the page: on a narrow screen the sheet gets out of the way.
          if (isSheet()) S.min = true;
        }
        apply();
        if (S.min) $(".pbar-open").focus({ preventScroll: true });
        $("#panel-live").textContent = "Answer ready";
      },
      quick ? 150 : 900,
    );
  }
  function panelState(v) {
    stopPlay();
    const m = META[hereKey()];
    S.special = v === "streaming" || v === "offline" ? v : "";
    S.min = false;
    S.rec = "";
    S.raw = [];
    S.ok = [];
    S.no = [];
    if (v === "empty" || v === "streaming") S.conv = [];
    if (v === "answered" && m) S.conv = [m.primary];
    if (v === "stub" && m) S.conv = [m.stub];
    if (v === "refusal") S.conv = ["refusal"];
    S.panel = true;
    scrollMode = "turn";
    apply();
  }

  // ---- Drawers: the estate tree and the Ask rail (overlays only when the frame is narrow) ----
  const DRAWERS = {
    tree: [".h-app", ".tree", ".tree-scrim", ".tree-toggle-btn"],
    rail: [".ask-layout", ".rail", ".ask-layout > .scrim", ".rail-toggle"],
  };
  function drawer(kind, open) {
    const [hostSel, panelSel, scrimSel, toggleSel] = DRAWERS[kind];
    const host = $(hostSel);
    const was = host.dataset[kind] === "open";
    host.dataset[kind] = open ? "open" : "closed";
    const p = $(panelSel);
    const overlay = getComputedStyle(p).position === "absolute";
    $(scrimSel).hidden = !(open && overlay);
    const toggles = $$(kind === "tree" ? "[data-action='toggle-tree'][aria-expanded]" : toggleSel);
    for (const t of toggles) t.setAttribute("aria-expanded", String(open));
    if (open && overlay) $("button, a", p)?.focus();
    else if (was && !open && p.contains(document.activeElement))
      toggles.find((t) => t.offsetParent)?.focus();
  }
  const isOpen = (kind) => $(DRAWERS[kind][0])?.dataset[kind] === "open";

  // ---- Command bar: go to and run. A question is handed to the assistant panel. ----
  const cmd = $("#cmd");
  let cmdOpener = null;
  const cmdItems = () =>
    $$(".cmd-list li:not([hidden]) .cmd-item", cmd).filter((e) => e.offsetParent !== null);
  function filterCmd() {
    const q = $("#cmd-q").value.trim();
    const lq = q.toLowerCase();
    let shown = 0;
    for (const li of $$(".cmd-list li", cmd)) {
      if (li.hasAttribute("data-keep")) continue;
      li.hidden = lq !== "" && !li.dataset.text.toLowerCase().includes(lq);
      if (!li.hidden && li.offsetParent !== null) shown++;
    }
    for (const sec of $$(".cmd-list section", cmd))
      sec.hidden = !$$("li", sec).some((li) => !li.hidden);
    $(".cmd-empty", cmd).hidden = shown > 0;
    $("#cmd-ask-text").textContent = q
      ? `Ask the assistant: ${q}`
      : "Ask the assistant about this view";
    return shown;
  }
  function openCmd() {
    if (cmd.hidden) cmdOpener = document.activeElement;
    cmd.dataset.scope = S.screen === "service" ? "entity" : "realm";
    cmd.hidden = false;
    $(".cmd-scrim").hidden = false;
    $("#cmd-q").value = "";
    filterCmd();
    $("#cmd-q").focus();
  }
  function closeCmd(user) {
    if (cmd.hidden) return false;
    cmd.hidden = true;
    $(".cmd-scrim").hidden = true;
    hideCard();
    if (user)
      (cmdOpener?.isConnected && cmdOpener.offsetParent ? cmdOpener : $(".cmd-field"))?.focus();
    cmdOpener = null;
    return true;
  }
  function cmdAsk() {
    const from = cmdOpener;
    closeCmd(false);
    if (onAsk()) return $("#ask-q").focus();
    openPanel(from?.isConnected ? from : $(".cmd-field"));
    const m = META[hereKey()];
    if (m) play(m.primary);
  }

  // ---- Citation card: opens on hover, and on click or Enter (pinned) ----
  const card = $("#hc");
  let pinned = null;
  let current = null;
  let timer = 0;
  function showCard(chip) {
    const tpl = chip.nextElementSibling;
    if (!tpl?.matches("template.card-src")) return;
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
    card.hidden = true;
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

  function tabMenu(open, focus) {
    const b = $("#tab-menu-btn");
    const l = $("#tab-menu-list");
    if (l.hidden === !open) return false;
    l.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
    if (open) $("[aria-checked='true']", l)?.focus();
    else if (focus) b.focus();
    return true;
  }
  function closeAll() {
    hideCard();
    closeCmd(false);
    tabMenu(false);
    for (const k of Object.keys(DRAWERS)) if (isOpen(k)) drawer(k, false);
    for (const d of $$("details.menu[open], details.reason[open]")) d.open = false;
  }
  function selectTab(k, focus) {
    S.tab = k;
    apply();
    const t = $(`.tabs [data-tab="${k}"]`);
    t.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus && t.offsetParent) t.focus();
  }

  // ---- Clicks (delegated) ----
  document.addEventListener("click", (e) => {
    const t = e.target;
    const setBtn = t.closest("[data-set]");
    if (setBtn) {
      const [k, v] = setBtn.dataset.set.split(":");
      return set(k, v);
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
      return go(link.dataset.go, link.dataset.item ?? "", true);
    }
    if (t.closest("a[data-inert]")) return e.preventDefault();
    const playBtn = t.closest("[data-play]");
    if (playBtn) return play(playBtn.dataset.play);
    const el = t.closest("[data-action]");
    const act = el?.dataset.action;
    if (act === "go-home") {
      e.preventDefault();
      return go("inbox", "", true);
    }
    if (act === "ask-back") {
      e.preventDefault();
      go(el.dataset.screen, el.dataset.item, false);
      return openPanel($(".assistant-btn"));
    }
    if (act === "toggle-theme") return set("theme", S.theme === "dark" ? "light" : "dark");
    if (act === "toggle-tree") return drawer("tree", !isOpen("tree"));
    if (act === "toggle-rail") return drawer("rail", !isOpen("rail"));
    if (act === "open-cmd") return openCmd();
    if (act === "close-cmd") return closeCmd(true);
    if (act === "cmd-ask") return cmdAsk();
    if (act === "toggle-panel") return S.panel ? closePanel(true) : openPanel(el);
    if (act === "open-panel") return openPanel(el);
    if (act === "close-panel") return closePanel(true);
    if (act === "min-panel") {
      S.min = true;
      apply();
      return $(".pbar-open").focus({ preventScroll: true });
    }
    if (act === "expand-panel") {
      S.min = false;
      apply();
      return panel.focus({ preventScroll: true });
    }
    if (act === "pbar-undo") {
      setFlag(el.dataset.flag, false);
      apply();
      return $(".pbar-open").focus({ preventScroll: true });
    }
    if (act === "rec-confirm" || act === "rec-cancel" || act === "rec-undo") {
      S.rec = { "rec-confirm": "confirmed", "rec-cancel": "cancelled", "rec-undo": "undone" }[act];
      apply();
      $("#panel-live").textContent = {
        confirmed: "Snoozed 1 item",
        cancelled: "Cancelled, nothing written",
        undone: "Snooze undone",
      }[S.rec];
      return (
        $(`.cf-settled[data-for="${S.rec}"] .btn`) ??
        ($("#panel-q").offsetParent ? $("#panel-q") : main)
      ).focus({ preventScroll: true });
    }
    if (act === "plan-approve" || act === "plan-reject") {
      if (el.disabled) return;
      S[act === "plan-approve" ? "ok" : "no"].push(el.dataset.plan);
      apply();
      return ($("#panel-q")?.offsetParent ? $("#panel-q") : main).focus({ preventScroll: true });
    }
    if (act === "new-conv") {
      stopPlay();
      scrollMode = "turn";
      S.rec = "";
      S.raw = [];
      S.ok = [];
      S.no = [];
      S.conv = [];
      S.special = "";
      apply();
      return $("#panel-q").focus();
    }
    if (act === "open-in-ask") {
      if (!S.conv.length) return;
      return go("ask", "", true);
    }
    if (act === "stop") {
      stopPlay();
      S.special = "";
      apply();
      return $("#panel-q").focus();
    }
    if (act === "ctx-remove") {
      S.drop.push("sel");
      apply();
      return $("#panel-q").focus();
    }
    if (act === "ctx-toggle-view") {
      const inBar = el.id === "ctxb-ctx-btn";
      S.drop = S.drop.includes("view") ? S.drop.filter((d) => d !== "view") : [...S.drop, "view"];
      apply();
      return (inBar ? $("#ctxb-ctx-btn") : $("#panel-q")).focus();
    }
    if (act === "toggle-tools") {
      S.tools = !S.tools;
      apply();
      return $("#ctxb-toggle").focus();
    }
    if (act === "toggle-pv") {
      S.pv = S.pv === "docked" ? "overlay" : "docked";
      apply();
      $("#panel-live").textContent =
        S.pv === "docked" ? "Panel docked beside the page" : "Panel is an overlay on the page";
      return $("#pv-toggle").focus();
    }
    if (act === "jump-end") {
      sc.scrollTop = sc.scrollHeight;
      updateEnd();
      return ($("#sug-strip .prompt-chip") ?? $("#panel-q")).focus({ preventScroll: true });
    }
    if (
      act === "undo-group" ||
      act === "undo-filter" ||
      act === "undo-highlight" ||
      act === "undo-tab"
    ) {
      setFlag(
        {
          "undo-group": "grouped",
          "undo-filter": "filtered",
          "undo-highlight": "highlight",
          "undo-tab": "tab",
        }[act],
        false,
      );
      const inPanel = panel.contains(el);
      apply();
      return (inPanel ? $("#panel-q") : main).focus({ preventScroll: true });
    }
    if (act === "tab-menu") return tabMenu($("#tab-menu-list").hidden, true);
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
    const pick = t.closest("[data-tab-pick]");
    if (pick) {
      tabMenu(false, true);
      return selectTab(pick.dataset.tabPick, false);
    }
    const tab = t.closest(".tabs [role='tab']");
    if (tab) return selectTab(tab.dataset.tab, false);
    const openTab = t.closest("[data-open-tab]");
    if (openTab) return selectTab(openTab.dataset.openTab, true);
    if (!t.closest(".tab-menu")) tabMenu(false);
    for (const d of $$("details.menu[open], details.reason[open]"))
      if (!d.contains(t)) d.open = false;
  });

  document.addEventListener("change", (e) => {
    if (e.target.id === "rc-screen-sel") {
      const [scr, sub] = e.target.value.split("-");
      go(scr, sub ?? "", false);
    } else if (e.target.id === "rc-pstate-sel") panelState(e.target.value);
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "cmd-q") filterCmd();
    // The record confirmation needs a reason before Confirm enables.
    if (e.target.matches?.(".cf-reason")) {
      const box = e.target.closest(".confirm");
      const has = e.target.value.trim() !== "";
      $("[data-action='rec-confirm']", box).disabled = !has;
      box.dataset.reason = String(has);
    }
  });
  // Opening the raw change of a plan block is what enables its Approve (toggle does not bubble).
  document.addEventListener(
    "toggle",
    (e) => {
      const d = e.target;
      if (!d.matches?.(".plan-raw") || !d.isConnected) return;
      const n = d.dataset.plan;
      if (d.open && !S.raw.includes(n)) {
        S.raw.push(n);
        const blk = d.closest(".plan-blk");
        blk.dataset.raw = "true";
        const ap = $("[data-action='plan-approve']", blk);
        if (ap) ap.disabled = false;
        syncUrl();
      }
    },
    true,
  );
  document.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.id !== "panel-form") return;
    const m = META[hereKey()];
    $("#panel-q").value = "";
    if (m) play(m.primary);
  });

  const focusables = (r) =>
    $$("button, a[href], input, textarea, summary, [tabindex='0']", r).filter(
      (x) => x.offsetParent !== null && !x.disabled,
    );
  function trap(e, box) {
    const f = focusables(box);
    const first = f[0];
    const last = f.at(-1);
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      return cmd.hidden ? openCmd() : closeCmd(true);
    }
    if (mod && e.key.toLowerCase() === "j") {
      e.preventDefault();
      closeCmd(false);
      return S.panel ? closePanel(true) : openPanel();
    }
    if (mod && e.key === "Enter" && e.target.id === "panel-q")
      return $("#panel-form").requestSubmit();
    if (e.key === "Escape") {
      if (current) {
        const c = current;
        hideCard();
        c.focus({ preventScroll: true });
      } else if (closeCmd(true)) {
        // closed
      } else if (tabMenu(false, true)) {
        // closed
      } else {
        const open = $("details.menu[open], details.reason[open]");
        if (open) {
          open.open = false;
          $("summary", open).focus();
        } else if (S.tools && S.panel && $("#ctx-bar").contains(e.target)) {
          S.tools = false;
          apply();
          $("#ctxb-toggle").focus();
        } else if (Object.keys(DRAWERS).some(isOpen)) {
          for (const k of Object.keys(DRAWERS)) if (isOpen(k)) drawer(k, false);
        } else if (
          S.panel &&
          !S.min &&
          (isSheet() || S.pv === "overlay" || panel.contains(e.target))
        )
          closePanel(true);
      }
      return;
    }
    if (e.key === "Enter" && e.target.id === "panel-q" && !e.shiftKey) {
      e.preventDefault();
      return $("#panel-form").requestSubmit();
    }
    const tab = e.target.closest?.(".tabs [role='tab']");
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
      return selectTab(tabs[n].dataset.tab, true);
    }
    const mi = e.target.closest?.("[data-tab-pick]");
    if (mi && ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      const items = $$("[data-tab-pick]");
      const i = items.indexOf(mi);
      const n =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      e.preventDefault();
      return items[n].focus();
    }
    if (e.key === "Tab" && S.panel && !S.min && isSheet() && panel.contains(e.target))
      return trap(e, panel);
    if (cmd.hidden || !cmd.contains(e.target)) return;
    const input = $("#cmd-q");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const items = [input, ...cmdItems()];
      const i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    } else if (e.key === "Enter" && e.target === input) {
      e.preventDefault();
      const q = input.value.trim();
      const first = q && !q.endsWith("?") && filterCmd() > 0 ? cmdItems()[1] : null;
      if (first) first.click();
      else cmdAsk();
    } else if (e.key === "Tab") trap(e, cmd);
  });
  document.addEventListener("scroll", () => !pinned && hideCard(), true);
  addEventListener("resize", () => {
    hideCard();
    for (const k of Object.keys(DRAWERS)) if (isOpen(k)) drawer(k, false);
    renderPanel();
  });
  addEventListener("hashchange", () => {
    if (location.hash.slice(1) === written) return;
    stopPlay();
    closeAll();
    scrollMode = "load";
    S = parse(location.hash);
    apply();
  });

  apply();
})();
