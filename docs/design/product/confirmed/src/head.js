// Runs before paint. All state lives in the URL fragment as hyphen-joined tokens, for example
// #service-backups-panel-answered-dark-narrow. Tokens: a screen, an inbox item or a service tab,
// panel, overlay (the panel's mode; docked is the default), tools (the context bar expanded),
// noview and nosel (the view or the selection left out of the context), turn ids, highlight,
// grouped, filtered, min (the sheet as a bar), confirmed, cancelled and undone (the record
// confirmation), rawNNNN, okNNNN and noNNNN (a plan block's raw change opened, approved,
// rejected), dark, and the widths w1600, w1280, w1170, w820 and narrow. The landing page is the
// Inbox. No query string is read or written anywhere.
(() => {
  const SCREENS = ["inbox", "coverage", "service", "backups", "plan", "timeline", "run", "ask"];
  const ITEMS = ["deploy", "incident", "failed", "missing", "cert", "proof", "agent", "drift"];
  const TABS = ["overview", "backups", "health", "changes", "deps", "logs", "docs", "secrets"];
  const TURN = /^(?:(?:in|ic|cv|sv|rp|pl|tl|rn)[1-5]|refusal)$/;
  const WIDTHS = {
    narrow: "narrow",
    wide: "wide",
    w1600: "w1600",
    w1280: "w1280",
    w1170: "w1170",
    w820: "w820",
  };
  function parse(hash) {
    const t = String(hash).replace(/^#/, "").toLowerCase().split("-").filter(Boolean);
    const S = {
      screen: "",
      item: "",
      tab: "overview",
      theme: "light",
      width: "wide",
      pv: "docked",
      panel: false,
      tools: false,
      drop: [],
      conv: [],
      alias: "",
      special: "",
      grouped: false,
      filtered: false,
      highlight: false,
      min: false,
      rec: "",
      raw: [],
      ok: [],
      no: [],
    };
    let i = 0;
    if (SCREENS.includes(t[0])) S.screen = t[i++];
    else if (t[0] === "home") i++;
    for (; i < t.length; i++) {
      const k = t[i];
      if (S.screen === "inbox" && ITEMS.includes(k)) S.item = k;
      else if (S.screen === "service" && TABS.includes(k)) S.tab = k;
      else if (k === "dark" || k === "light") S.theme = k;
      else if (WIDTHS[k]) S.width = k;
      else if (k === "highlight") S.highlight = true;
      else if (k === "min") S.min = true;
      else if (k === "confirmed" || k === "cancelled" || k === "undone") S.rec = k;
      else if (/^(raw|ok|no)\d{4}$/.test(k)) S[k.slice(0, k.length - 4)].push(k.slice(-4));
      else if (k === "tools") S.tools = true;
      else if (k === "noview" || k === "nosel") S.drop.push(k.slice(2));
      else if (k === "overlay" || k === "docked") S.pv = k;
      else if (k === "panel") S.panel = true;
      else if (k === "grouped") S.grouped = true;
      else if (k === "filtered") S.filtered = true;
      else if (k === "streaming" || k === "offline") S.special = k;
      else if (k === "answered" || k === "stub") S.alias = k;
      else if (TURN.test(k)) S.conv.push(k);
    }
    if (!S.screen) S.screen = "inbox";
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
