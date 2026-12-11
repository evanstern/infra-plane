import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/inventory.tsx"),
  route("vms/:vmid", "routes/vms.$vmid.tsx"),
  route("backups", "routes/backups.tsx"),
  route("backups/:key", "routes/backups.$key.tsx"),
  route("plans", "routes/plans.tsx"),
  route("plans/:id", "routes/plans.$id.tsx"),
  route("ask", "routes/ask.tsx"),
  route("ask/:id", "routes/ask.$id.tsx"),
  route("conversations", "routes/conversations.tsx"),
  route("timeline", "routes/timeline.tsx"),
  route("audit", "routes/audit.tsx"),
  route("agent-keys", "routes/agent-keys.tsx"),
  route("design", "routes/design.tsx"),
] satisfies RouteConfig;
