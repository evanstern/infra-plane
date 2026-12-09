/* TASK-9 round 1 — shared wiring only (no styling).
   - Mono font switcher: sets --font-mono on :root. Also honours ?mono=jetbrains|plex|geist.
   - Theme filter: shows both / light / dark frames. Also honours ?themes=light|dark. */
(function () {
  var MONO = {
    jetbrains: '"JetBrains Mono", ui-monospace, monospace',
    plex: '"IBM Plex Mono", ui-monospace, monospace',
    geist: '"Geist Mono", ui-monospace, monospace'
  };

  function param(name) {
    var m = new RegExp("[?&]" + name + "=([^&]+)").exec(window.location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function setMono(key) {
    if (!MONO[key]) key = "jetbrains";
    document.documentElement.style.setProperty("--font-mono", MONO[key]);
    document.documentElement.setAttribute("data-mono", key);
    var sel = document.querySelectorAll("[data-mono-switch]");
    for (var i = 0; i < sel.length; i++) sel[i].value = key;
  }

  function setThemes(which) {
    document.documentElement.setAttribute("data-show-themes", which || "both");
    var sel = document.querySelectorAll("[data-theme-switch]");
    for (var i = 0; i < sel.length; i++) sel[i].value = which || "both";
  }

  function init() {
    // No persistence: every load starts on JetBrains Mono unless ?mono= says otherwise.
    setMono(param("mono") || "jetbrains");
    setThemes(param("themes") || "both");
    document.addEventListener("change", function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-mono-switch")) setMono(t.value);
      if (t.hasAttribute("data-theme-switch")) setThemes(t.value);
    });
  }

  window.RoundOne = { setMono: setMono, setThemes: setThemes, param: param };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
