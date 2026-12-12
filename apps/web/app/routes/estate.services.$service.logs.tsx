import { useOutletContext } from "react-router";
import { StackLogs } from "~/components/stack-logs";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { serviceTabView } from "~/lib/views";

export const handle = { view: serviceTabView("logs") };

// The service's Logs tab is its stack's Logs tab (spec 046 R4), over the stack the layout found.
export function meta() {
  return [{ title: "Service logs - infra-plane" }];
}

export default function ServiceLogsTab() {
  const { stack } = useOutletContext<ServiceLayoutData>();
  if (!stack) {
    return (
      <p className="text-sm text-muted-foreground">No runtime host reports this service's stack.</p>
    );
  }
  return <StackLogs host={stack.host} detail={stack.detail} />;
}
