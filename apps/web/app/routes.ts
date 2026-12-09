import { index, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/inventory.tsx"),
  route("plans", "routes/plans.tsx"),
  route("audit", "routes/audit.tsx"),
  route("agent-keys", "routes/agent-keys.tsx"),
] satisfies RouteConfig;
