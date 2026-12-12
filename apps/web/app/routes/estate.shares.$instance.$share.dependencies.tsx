import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { shareTabView } from "~/lib/views";
import type { Route } from "./+types/estate.shares.$instance.$share.dependencies";

export const handle = { view: shareTabView("dependencies") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Share ${params.instance}/${params.share} dependencies - infra-plane` }];
}

// Dependencies between shares and services ("reads share") are TASK-47's. Until it lands this tab
// says so; the declared client mounts are on the Overview tab.
export default function ShareDependenciesTab() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Dependencies</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          Nothing is recorded here yet. Which services read this share is the work of TASK-47
          (dependencies between entities); until it lands, the hosts that mount the share are on the
          Overview tab.
        </p>
      </CardContent>
    </Card>
  );
}
