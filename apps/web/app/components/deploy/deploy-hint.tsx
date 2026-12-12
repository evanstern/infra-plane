import { DEPLOY_CONFIG_HINT } from "~/lib/deploys";

/** Says which config key would turn Deploy on for a stack no runner serves (spec 058, US1). */
export function DeployHint() {
  return (
    <p data-slot="deploy-hint" className="text-sm text-muted-foreground">
      {DEPLOY_CONFIG_HINT}
    </p>
  );
}
