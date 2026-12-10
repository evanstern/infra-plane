(() => {
  const q = new URLSearchParams(location.search);
  const r = document.documentElement;
  const states = [
    "empty",
    "streaming",
    "answered",
    "abstained",
    "retracted",
    "error",
    "second-turn",
  ];
  const s = q.get("state");
  r.dataset.state = states.includes(s) ? s : "answered";
  r.dataset.theme = q.get("theme") === "dark" ? "dark" : "light";
  r.dataset.width = q.get("width") === "narrow" ? "narrow" : "wide";
  if (q.get("embed") === "1") r.dataset.embed = "";
})();
