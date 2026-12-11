(() => {
  const r = document.documentElement;
  const q = new URLSearchParams(location.search);
  function theme(v) {
    r.dataset.theme = v;
    for (const b of document.querySelectorAll("[data-theme-set]"))
      b.setAttribute("aria-pressed", String(b.dataset.themeSet === v));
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
    if (e.target.closest("a[data-inert]")) e.preventDefault();
  });
  theme(q.get("theme") === "dark" ? "dark" : "light");
})();
