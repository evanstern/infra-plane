// Runs before paint. The fragment is the id of an element: a screen, or a section inside one.
// Nothing else is kept in the address, and no query string is read or written. Theme, width and
// the panel are the controls' own state; they last for the visit.
(() => {
  const V = window.__VIEWS__;
  const HOME = window.__HOME__;
  const r = document.documentElement;
  function resolve(hash) {
    const id = String(hash).replace(/^#/, "");
    return V[id] ? id : HOME;
  }
  function apply() {
    const id = resolve(location.hash);
    const v = V[id];
    r.dataset.view = v.view;
    // The confirmed frame shows the estate tree on its Estate screens only.
    r.dataset.screen = v.tree ? "coverage" : "plan";
    r.dataset.here = v.here;
    return { id, v };
  }
  let mem = {};
  try {
    mem = JSON.parse(sessionStorage.getItem("ce-round-1") || "{}");
  } catch {}
  r.dataset.theme = mem.theme === "dark" ? "dark" : "light";
  r.dataset.width = mem.width === "narrow" ? "narrow" : "wide";
  apply();
  window.CE = { V, apply, mem };
})();
