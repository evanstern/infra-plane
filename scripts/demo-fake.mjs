// Demo helper: change a fake VM's state out of band, like an outside change on a real host.
// Usage: pnpm demo:fake <stop|start> <vm name>
// Talks to the fake hypervisor's control port: IP_FAKE_CONTROL_URL (default http://localhost:9500).
const [action, name] = process.argv.slice(2);
if (!["stop", "start"].includes(action ?? "") || !name) {
  console.error("usage: pnpm demo:fake <stop|start> <vm name>");
  process.exit(2);
}
const base = (process.env.IP_FAKE_CONTROL_URL ?? "http://localhost:9500").replace(/\/+$/, "");
try {
  const res = await fetch(`${base}/vms/${encodeURIComponent(name)}/${action}`, { method: "POST" });
  if (res.status !== 204) {
    console.error(`HTTP ${res.status}: ${(await res.text()).trim()}`);
    process.exit(1);
  }
  console.log(`${name}: ${action === "stop" ? "stopped" : "started"}`);
} catch (err) {
  console.error(`cannot reach ${base}: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
