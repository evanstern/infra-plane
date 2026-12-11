// The overview keeps only the theme, in the fragment: index.html#dark.
(() => {
  const r = document.documentElement;
  function theme(v, write) {
    r.dataset.theme = v;
    for (const b of document.querySelectorAll("[data-theme-set]"))
      b.setAttribute("aria-pressed", String(b.dataset.themeSet === v));
    for (const a of document.querySelectorAll("a[data-href]"))
      a.href = `${a.dataset.href}${v === "dark" ? "-dark" : ""}`;
    if (!write) return;
    try {
      history.replaceState(null, "", `#${v}`);
    } catch {
      // A sandboxed viewer may refuse; the page still works.
    }
  }
  const read = () =>
    location.hash.replace(/^#/, "").split("-").includes("dark") ? "dark" : "light";
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-theme-set]");
    if (b) theme(b.dataset.themeSet, true);
    if (e.target.closest("a[data-inert]")) e.preventDefault();
  });
  // The anatomy samples of the plan block and the confirmation keep their one rule.
  document.addEventListener(
    "toggle",
    (e) => {
      const blk = e.target.closest?.(".plan-blk");
      if (!blk || !e.target.matches(".plan-raw") || !e.target.open) return;
      blk.dataset.raw = "true";
      const ap = blk.querySelector("[data-action='plan-approve']");
      if (ap) ap.disabled = false;
    },
    true,
  );
  document.addEventListener("input", (e) => {
    if (!e.target.matches?.(".cf-reason")) return;
    const box = e.target.closest(".confirm");
    const has = e.target.value.trim() !== "";
    box.querySelector("[data-action='rec-confirm']").disabled = !has;
    box.dataset.reason = String(has);
  });
  addEventListener("hashchange", () => theme(read(), false));
  theme(read(), false);
})();
