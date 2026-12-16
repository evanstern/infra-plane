// Added to the frame's script: a pressed tab shows its panel and hides the others of its group.
(() => {
  document.addEventListener("click", (ev) => {
    const tab = ev.target.closest("[data-tab]");
    if (!tab) return;
    const [group] = tab.dataset.tab.split(":");
    for (const t of document.querySelectorAll(`[data-tab^="${group}:"]`))
      t.setAttribute("aria-selected", String(t === tab));
    for (const p of document.querySelectorAll(`[data-panel^="${group}:"]`))
      p.hidden = p.dataset.panel !== tab.dataset.tab;
  });
})();
