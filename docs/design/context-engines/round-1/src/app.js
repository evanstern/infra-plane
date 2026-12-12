// The mock-up's own behaviour: show the screen the fragment names, and the four controls.
(() => {
  const { apply, mem } = window.CE;
  const r = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $(".h-app");
  const panel = $("#assistant");
  const frame = $(".frame");
  const save = () => {
    try {
      sessionStorage.setItem("ce-round-1", JSON.stringify(mem));
    } catch {}
  };
  const isSheet = () => frame.clientWidth < 700;

  function setPanel(open) {
    panel.hidden = !open;
    app.dataset.panel = open ? "open" : "closed";
    app.dataset.sheet = open && isSheet() ? "full" : "";
    for (const b of $$("[data-action='toggle-panel'][aria-expanded]"))
      b.setAttribute("aria-expanded", String(open));
    for (const b of $$("[data-set^='panel:']"))
      b.setAttribute("aria-pressed", String(b.dataset.set === `panel:${open ? "open" : "closed"}`));
  }
  function setTree(open) {
    app.dataset.tree = open ? "open" : "closed";
    $(".tree-scrim").hidden = !open;
    for (const b of $$("[data-action='toggle-tree'][aria-expanded]"))
      b.setAttribute("aria-expanded", String(open));
  }
  function setTheme(t) {
    r.dataset.theme = t;
    mem.theme = t;
    save();
    for (const b of $$("[data-action='toggle-theme']")) {
      b.setAttribute(
        "aria-label",
        t === "dark" ? "Switch to the light theme" : "Switch to the dark theme",
      );
      b.innerHTML = $(t === "dark" ? "#ic-sun" : "#ic-moon").innerHTML;
    }
    for (const b of $$("[data-set^='theme:']"))
      b.setAttribute("aria-pressed", String(b.dataset.set === `theme:${t}`));
  }
  function setWidth(w) {
    r.dataset.width = w;
    mem.width = w;
    save();
    for (const b of $$("[data-set^='width:']"))
      b.setAttribute("aria-pressed", String(b.dataset.set === `width:${w}`));
    setPanel(app.dataset.panel === "open");
  }

  function show(scroll) {
    const { id, v } = apply();
    for (const a of $$(".h-nav [data-navkey]")) {
      if (a.dataset.navkey === v.nav) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    for (const a of $$(".tree-link[data-tree]")) {
      if (a.dataset.tree === v.tk) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    const sel = $("#rc-screen-sel");
    if (sel) sel.value = v.view;
    setTree(false);
    for (const l of $$(".tab-menu-list")) l.hidden = true;
    document.title = `${document.body.dataset.title} · ${v.title}`;
    if (scroll) {
      const el = document.getElementById(id);
      if (id === v.view) $("#main").scrollTop = 0;
      else el?.scrollIntoView({ block: "start" });
    }
  }

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-action], [data-set], [data-href], a[data-inert]");
    if (!t) return;
    if (t.matches("a[data-inert]")) return ev.preventDefault();
    if (t.dataset.href) {
      location.hash = t.dataset.href;
      return;
    }
    if (t.dataset.set) {
      const [k, v] = t.dataset.set.split(":");
      if (k === "theme") setTheme(v);
      if (k === "width") setWidth(v);
      if (k === "panel") setPanel(v === "open");
      return;
    }
    const act = t.dataset.action;
    if (act === "toggle-theme") setTheme(r.dataset.theme === "dark" ? "light" : "dark");
    if (act === "toggle-panel") setPanel(app.dataset.panel !== "open");
    if (act === "open-panel") setPanel(true);
    if (act === "toggle-tree") setTree(app.dataset.tree !== "open");
    if (act === "tree-toggle") {
      const li = t.closest("li");
      const open = t.getAttribute("aria-expanded") !== "true";
      t.setAttribute("aria-expanded", String(open));
      const ul = li.querySelector(":scope > ul");
      if (ul) ul.hidden = !open;
    }
    if (act === "tab-menu") {
      const list = document.getElementById(t.getAttribute("aria-controls"));
      list.hidden = !list.hidden;
      t.setAttribute("aria-expanded", String(!list.hidden));
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      setTree(false);
      for (const l of $$(".tab-menu-list")) l.hidden = true;
    }
    if (ev.key.toLowerCase() === "j" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      setPanel(app.dataset.panel !== "open");
    }
  });
  $("#rc-screen-sel")?.addEventListener("change", (ev) => {
    location.hash = ev.target.value;
  });
  window.addEventListener("hashchange", () => show(true));
  for (const f of $$("form")) f.addEventListener("submit", (ev) => ev.preventDefault());

  setTheme(r.dataset.theme);
  setWidth(r.dataset.width);
  setPanel(false);
  show(true);
})();
