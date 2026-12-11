// Runs before paint. All state lives in the URL fragment as hyphen-joined tokens, for example
// #service-backups-panel-answered-dark-narrow. No query string is read or written anywhere.
(() => {
  const SCREENS = ["inbox", "coverage", "service", "backups", "plan", "timeline", "run", "ask"];
  const ITEMS = ["deploy", "incident", "failed", "missing", "cert", "proof", "agent", "drift"];
  const TABS = ["overview", "backups", "health", "changes", "deps", "logs", "docs", "secrets"];
  const TURN = /^(?:(?:in|ic|cv|sv|rp|pl|tl|rn)[1-4]|refusal)$/;
  function parse(hash) {
    const t = String(hash).replace(/^#/, "").toLowerCase().split("-").filter(Boolean);
    const S = {
      screen: "",
      item: "",
      tab: "overview",
      theme: "light",
      width: "wide",
      landing: "inbox",
      pv: "docked",
      panel: false,
      conv: [],
      alias: "",
      special: "",
      grouped: false,
      filtered: false,
    };
    let i = 0;
    if (SCREENS.includes(t[0])) S.screen = t[i++];
    else if (t[0] === "home") i++;
    for (; i < t.length; i++) {
      const k = t[i];
      if (S.screen === "inbox" && ITEMS.includes(k)) S.item = k;
      else if (S.screen === "service" && TABS.includes(k)) S.tab = k;
      else if (k === "dark" || k === "light") S.theme = k;
      else if (k === "narrow" || k === "wide") S.width = k;
      else if (k === "homecoverage") S.landing = "coverage";
      else if (k === "homeinbox") S.landing = "inbox";
      else if (k === "overlay" || k === "docked") S.pv = k;
      else if (k === "panel") S.panel = true;
      else if (k === "grouped") S.grouped = true;
      else if (k === "filtered") S.filtered = true;
      else if (k === "streaming" || k === "offline") S.special = k;
      else if (k === "answered" || k === "stub") S.alias = k;
      else if (TURN.test(k)) S.conv.push(k);
    }
    if (!S.screen) S.screen = S.landing;
    return S;
  }
  const S = parse(location.hash);
  const r = document.documentElement;
  r.dataset.screen = S.screen;
  r.dataset.theme = S.theme;
  r.dataset.width = S.width;
  r.dataset.item = S.item;
  window.IP = { parse, S, SCREENS, ITEMS, TABS };
})();
