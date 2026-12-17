import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),

  // The Inbox (spec 034): the list is the layout; the evidence view of an item is its child, so
  // the list keeps its place while an item is open. Narrow screens show one or the other.
  route("inbox", "routes/inbox.tsx", [route(":item", "routes/inbox.$item.tsx")]),

  // Estate (SPEC 5.7). Entity pages are layouts with their tabs as nested routes: a card adds a
  // tab by adding a child here and an entry in lib/entity-tabs.ts.
  route("estate", "routes/estate.tsx"),
  route("estate/nodes/:node", "routes/estate.nodes.$node.tsx", [
    index("routes/estate.nodes.$node._index.tsx"),
    route("health", "routes/estate.nodes.$node.health.tsx"),
    route("resources", "routes/estate.nodes.$node.resources.tsx"),
    route("changes", "routes/estate.nodes.$node.changes.tsx"),
    route("logs", "routes/estate.nodes.$node.logs.tsx"),
  ]),
  // Provision a VM through IaC (spec 076): the form, and the proposal an Inbox item links to.
  // "proposals" is a static segment, so it ranks above `:vmid`.
  route("provision", "routes/provision.tsx"),
  route("estate/vms/proposals/:id", "routes/estate.vms.proposals.$id.tsx"),
  route("estate/vms/:vmid", "routes/estate.vms.$vmid.tsx", [
    index("routes/estate.vms.$vmid._index.tsx"),
    route("backups", "routes/estate.vms.$vmid.backups.tsx"),
    route("snapshots", "routes/estate.vms.$vmid.snapshots.tsx"),
    route("resources", "routes/estate.vms.$vmid.resources.tsx"),
    route("console", "routes/estate.vms.$vmid.console.tsx"),
    route("health", "routes/estate.vms.$vmid.health.tsx"),
    route("changes", "routes/estate.vms.$vmid.changes.tsx"),
    route("logs", "routes/estate.vms.$vmid.logs.tsx"),
    route("docs", "routes/estate.vms.$vmid.docs.tsx"),
  ]),
  route("estate/stacks/:stack", "routes/estate.stacks.$stack.tsx", [
    index("routes/estate.stacks.$stack._index.tsx"),
    route("health", "routes/estate.stacks.$stack.health.tsx"),
    route("changes", "routes/estate.stacks.$stack.changes.tsx"),
    route("dependencies", "routes/estate.stacks.$stack.dependencies.tsx"),
    route("secrets", "routes/estate.stacks.$stack.secrets.tsx"),
    route("logs", "routes/estate.stacks.$stack.logs.tsx"),
  ]),
  // Services (spec 046): "new" is a static segment, so it ranks above `:service`.
  route("estate/services/new", "routes/estate.services.new.tsx"),
  route("estate/services/:service", "routes/estate.services.$service.tsx", [
    index("routes/estate.services.$service._index.tsx"),
    route("backups", "routes/estate.services.$service.backups.tsx"),
    route("health", "routes/estate.services.$service.health.tsx"),
    route("changes", "routes/estate.services.$service.changes.tsx"),
    route("dependencies", "routes/estate.services.$service.dependencies.tsx"),
    route("secrets", "routes/estate.services.$service.secrets.tsx"),
    route("routes", "routes/estate.services.$service.routes.tsx"),
    route("dns-records", "routes/estate.services.$service.dns-records.tsx"),
    route("logs", "routes/estate.services.$service.logs.tsx"),
    route("docs", "routes/estate.services.$service.docs.tsx"),
  ]),
  // Shares (spec 060): the key is `share:<instance>/<share>`, so the address has both segments.
  route("estate/shares", "routes/estate.shares.tsx"),
  route("estate/shares/:instance", "routes/estate.shares.$instance.tsx"),
  route("estate/shares/:instance/:share", "routes/estate.shares.$instance.$share.tsx", [
    index("routes/estate.shares.$instance.$share._index.tsx"),
    route("health", "routes/estate.shares.$instance.$share.health.tsx"),
    route("dependencies", "routes/estate.shares.$instance.$share.dependencies.tsx"),
    route("changes", "routes/estate.shares.$instance.$share.changes.tsx"),
  ]),
  // Discovered devices (spec 129): the list, and one device with its Overview.
  route("estate/devices", "routes/estate.devices.tsx"),
  route("estate/devices/:key", "routes/estate.devices.$key.tsx", [
    index("routes/estate.devices.$key._index.tsx"),
  ]),
  // Context engines (spec 082): the list, and one engine with its tabs. "new" is reserved for Add engine.
  route("estate/engines", "routes/estate.engines.tsx"),
  route("estate/engines/:engine", "routes/estate.engines.$engine.tsx", [
    index("routes/estate.engines.$engine._index.tsx"),
    route("retrieval", "routes/estate.engines.$engine.retrieval.tsx"),
    route("health", "routes/estate.engines.$engine.health.tsx"),
    route("changes", "routes/estate.engines.$engine.changes.tsx"),
  ]),
  route("estate/reports/storage", "routes/estate.reports.storage.tsx"),
  route("estate/reports/expiry", "routes/estate.reports.expiry.tsx"),
  route("estate/map", "routes/estate.map.tsx"),
  route("estate/reports/backups", "routes/estate.reports.backups.tsx"),
  route("estate/reports/backups/:key", "routes/estate.reports.backups.$key.tsx"),
  route("estate/reports/health", "routes/estate.reports.health.tsx"),
  route("estate/reports/drift", "routes/estate.reports.drift.tsx"),
  route("secrets", "routes/secrets.tsx"),
  // Available image updates (spec 075): reached from an Inbox item and the stack page.
  route("updates", "routes/updates.tsx"),
  route("estate/reports/hygiene", "routes/estate.reports.hygiene.tsx"),
  route("estate/reports/logs", "routes/estate.reports.logs.tsx"),

  // Old addresses redirect (301), keeping the query string (spec 032 D3).
  route("vms/:vmid", "routes/redirect.vms.$vmid.tsx"),
  route("backups", "routes/redirect.backups.tsx"),
  route("backups/:key", "routes/redirect.backups.$key.tsx"),

  route("agents", "routes/agents.tsx"),
  route("agents/runs/:id", "routes/agents.runs.$id.tsx"),
  route("agents/reports/:id", "routes/agents.reports.$id.tsx"),
  // The weekly retrospective review (spec 177).
  route("retrospective/:id", "routes/retrospective.$id.tsx"),
  // Executable runbooks (spec 118): the id is the document id, `<source>:<item>`.
  route("agents/runbooks/:id", "routes/agents.runbooks.$id.tsx"),

  route("settings", "routes/settings.tsx"),

  // The household status page (spec 133): its own address, in a minimal shell (see root.tsx).
  route("status", "routes/status.tsx"),

  route("plans", "routes/plans.tsx"),
  route("plans/:id", "routes/plans.$id.tsx"),
  route("ask", "routes/ask.tsx"),
  route("ask/:id", "routes/ask.$id.tsx"),
  route("conversations", "routes/conversations.tsx"),
  // The memory wiki (spec 179): proposed and accepted notes.
  route("memory", "routes/memory.tsx"),
  route("timeline", "routes/timeline.tsx"),
  // An incident has a page and no list (spec 066 D7); the Timeline lists them by kind.
  route("incidents/:id", "routes/incidents.$id.tsx"),
  route("audit", "routes/audit.tsx"),
  route("agent-keys", "routes/agent-keys.tsx"),
  route("design", "routes/design.tsx"),
] satisfies RouteConfig;
