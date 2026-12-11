(() => {
  const q = new URLSearchParams(location.search);
  const r = document.documentElement;
  const screens = ["home", "service", "backups", "approve", "timeline", "run", "ask"];
  const s = q.get("screen");
  r.dataset.screen = screens.includes(s) ? s : "home";
  r.dataset.theme = q.get("theme") === "dark" ? "dark" : "light";
  r.dataset.width = q.get("width") === "narrow" ? "narrow" : "wide";
  r.dataset.item = r.dataset.screen === "approve" ? "plan" : (q.get("item") ?? "");
  if (q.get("embed") === "1") r.dataset.embed = "";
})();
