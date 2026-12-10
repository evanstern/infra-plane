// Demo helper: change the fake document source out of band, like an outside change to a wiki.
// Usage: pnpm demo:qa <bump-version <item>|slow <source>|down <source>|up <source>>
// The only fake source is the demo document source "docs"; its one control port serves it.
// Talks to IP_FAKE_SOURCE_CONTROL_URL (default http://localhost:9501).
const usage = "usage: pnpm demo:qa <bump-version <item>|slow <source>|down <source>|up <source>>";
const [action, target] = process.argv.slice(2);
if (!["bump-version", "slow", "down", "up"].includes(action ?? "") || !target) {
  console.error(usage);
  process.exit(2);
}
const SOURCE = "docs";
if (action !== "bump-version" && target !== SOURCE) {
  console.error(`unknown source "${target}": the only fake source is "${SOURCE}"`);
  process.exit(2);
}
const base = (process.env.IP_FAKE_SOURCE_CONTROL_URL ?? "http://localhost:9501").replace(
  /\/+$/,
  "",
);
const path = action === "bump-version" ? `/items/${encodeURIComponent(target)}/bump` : `/${action}`;
const said = {
  "bump-version": `${target}: version advanced`,
  slow: `${target}: slow (calls hang past the deadline)`,
  down: `${target}: down`,
  up: `${target}: back to normal`,
};
try {
  const res = await fetch(`${base}${path}`, { method: "POST" });
  if (res.status !== 204) {
    console.error(`HTTP ${res.status}: ${(await res.text()).trim()}`);
    process.exit(1);
  }
  console.log(said[action]);
} catch (err) {
  console.error(`cannot reach ${base}: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
