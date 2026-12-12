// Checks the built pages and takes the round's screenshots. Needs Playwright, which the build
// does not: node docs/design/context-engines/round-1/shots.cjs [--check-only]
const { chromium } = require("playwright");
const { join } = require("node:path");

const here = __dirname;
const url = (f, id = "") => `file://${join(here, f)}${id ? `#${id}` : ""}`;
const SHOTS = {
  a: [
    ["engines", "01-engines-list"],
    ["akashic", "02-akashic-overview", { panel: true }],
    ["akashic-corpus", "03-akashic-corpus"],
    ["open-brain-corpus", "04-open-brain-thin"],
    ["team-wiki", "05-team-wiki-unreachable"],
    ["akashic-retrieval", "06-akashic-retrieval"],
    ["open-brain-settings", "07-open-brain-settings"],
    ["add", "08-add-engine"],
    ["coverage", "09-coverage-documented"],
    ["plan", "10-plan"],
    ["ask", "11-ask-sources-line"],
  ],
  b: [
    ["knowledge", "01-knowledge-lens"],
    ["akashic", "02-akashic-report", { panel: true }],
    ["akashic-corpus", "03-akashic-corpus"],
    ["open-brain", "04-open-brain-thin"],
    ["team-wiki", "05-team-wiki-unreachable"],
    ["akashic-retrieval", "06-akashic-retrieval"],
    ["open-brain-settings", "07-open-brain-settings"],
    ["coverage", "09-coverage-documented"],
  ],
  c: [
    ["coverage", "01-estate-engine-mark"],
    ["external", "01b-external-engines"],
    ["akashic", "02-akashic-service-overview", { panel: true }],
    ["akashic-engine", "03-akashic-engine-tab-corpus"],
    ["open-brain-corpus", "04-open-brain-thin"],
    ["team-wiki", "05-team-wiki-unreachable"],
    ["akashic-engine-retrieval", "06-akashic-engine-retrieval"],
    ["akashic-engine-settings", "07-akashic-engine-settings"],
    ["akashic-health", "08-akashic-health-split"],
  ],
};
const NARROW = {
  a: ["engines", "akashic"],
  b: ["knowledge", "akashic"],
  c: ["external", "akashic-engine"],
};

(async () => {
  const checkOnly = process.argv.includes("--check-only");
  const browser = await chromium.launch();
  let bad = 0;
  const fail = (m) => {
    bad++;
    console.error(`FAIL ${m}`);
  };
  for (const f of ["index.html", "option-a.html", "option-b.html", "option-c.html"]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    page.on("console", (m) => m.type() === "error" && fail(`${f}: console: ${m.text()}`));
    page.on("pageerror", (e) => fail(`${f}: ${e.message}`));
    await page.goto(url(f));
    // Every link: a fragment names an element here; a file link names a page of the round, and
    // its fragment an element there. A bare "#" is allowed only on a link marked data-inert.
    const links = await page.$$eval("a[href]", (as) =>
      as.map((a) => [a.getAttribute("href"), a.hasAttribute("data-inert")]),
    );
    const ids = {};
    for (const [href, inert] of links) {
      if (href === "#") {
        if (!inert) fail(`${f}: a bare # link that is not marked inert`);
        continue;
      }
      if (/^[a-z]+:|\?/.test(href))
        fail(`${f}: link leaves the page or has a query string: ${href}`);
      const [file, frag] = href.split("#");
      const target = file || f;
      if (!/^(index|option-[abc])\.html$/.test(target)) fail(`${f}: unknown file ${href}`);
      if (frag === undefined) continue;
      if (!ids[target]) {
        const p = target === f ? page : await browser.newPage();
        if (p !== page) await p.goto(url(target));
        ids[target] = new Set(await p.$$eval("[id]", (els) => els.map((e) => e.id)));
        if (p !== page) await p.close();
      }
      if (!ids[target].has(frag)) fail(`${f}: ${href} names no element`);
    }
    // Every screen shows exactly one view, and nothing overflows the frame sideways.
    if (f !== "index.html") {
      const views = await page.$$eval(".view", (els) => els.map((e) => e.id));
      for (const id of views) {
        await page.goto(url(f, id));
        const shown = await page.$$eval(".view", (els) =>
          els.filter((e) => getComputedStyle(e).display !== "none").map((e) => e.id),
        );
        if (shown.length !== 1 || shown[0] !== id)
          fail(`${f}#${id}: shows ${shown.join(",") || "nothing"}`);
        const over = await page.$eval("#main", (m) => m.scrollWidth - m.clientWidth);
        if (over > 1) fail(`${f}#${id}: main overflows sideways by ${over}px at 1440`);
      }
    }
    console.log(`${f}: ${links.length} links checked`);
    await page.close();
  }
  if (!checkOnly) {
    for (const [k, list] of Object.entries(SHOTS)) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
        deviceScaleFactor: 1,
      });
      for (const [id, name, opts = {}] of list) {
        await page.goto(url(`option-${k}.html`, id));
        await page.reload();
        if (opts.panel) await page.click("[data-set='panel:open']");
        await page.waitForTimeout(150);
        await page.screenshot({ path: join(here, "shots", `${k}-${name}-1440-light.png`) });
      }
      await page.close();
      const phone = await browser.newPage({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
      });
      for (const id of NARROW[k]) {
        await phone.goto(url(`option-${k}.html`, id));
        await phone.reload();
        await phone.click("[data-set='theme:dark']");
        await phone.waitForTimeout(150);
        const over = await phone.$eval("#main", (m) => m.scrollWidth - m.clientWidth);
        if (over > 1) fail(`option-${k}#${id}: main overflows sideways by ${over}px at 390`);
        // The frame is as tall as the window; grow the window to the page to show the whole screen.
        const h = await phone.$eval("#main", (m) => m.scrollHeight);
        await phone.setViewportSize({ width: 390, height: Math.min(Math.max(844, h + 160), 3200) });
        await phone.screenshot({ path: join(here, "shots", `${k}-${id}-390-dark.png`) });
        await phone.setViewportSize({ width: 390, height: 844 });
      }
      await phone.close();
    }
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
    });
    await page.goto(url("index.html"));
    await page.screenshot({ path: join(here, "shots", "index-1440-light.png"), fullPage: true });
    await page.close();
  }
  await browser.close();
  console.log(bad ? `${bad} problems` : "no problems");
  process.exit(bad ? 1 : 0);
})();
