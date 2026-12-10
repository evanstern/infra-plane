(() => {
  const r = document.documentElement;
  const q = new URLSearchParams(location.search);
  r.dataset.theme = q.get("theme") === "dark" ? "dark" : "light";
  function scale() {
    for (const t of document.querySelectorAll(".thumb")) {
      const f = t.querySelector("iframe");
      f.style.transform = `scale(${t.clientWidth / 1440})`;
    }
  }
  function theme(v) {
    r.dataset.theme = v;
    for (const b of document.querySelectorAll("[data-theme-set]"))
      b.setAttribute("aria-pressed", String(b.dataset.themeSet === v));
    for (const f of document.querySelectorAll(".thumb iframe"))
      f.src = f.dataset.base + (v === "dark" ? "&theme=dark" : "&theme=light");
    for (const a of document.querySelectorAll("a[data-href]"))
      a.href = `${a.dataset.href}${a.dataset.href.includes("?") ? "&" : "?"}theme=${v}`;
    try {
      history.replaceState(null, "", `?theme=${v}`);
    } catch {
      // file:// may refuse.
    }
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-theme-set]");
    if (b) theme(b.dataset.themeSet);
  });
  addEventListener("resize", scale);
  theme(r.dataset.theme);
  scale();
})();
