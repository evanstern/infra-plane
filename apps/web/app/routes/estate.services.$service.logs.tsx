import { useOutletContext } from "react-router";
import { StoreOrRuntimeLogs } from "~/components/logs/store-logs";
import { StackLogs } from "~/components/stack-logs";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { serviceTabView } from "~/lib/views";

export const handle = { view: serviceTabView("logs") };

// The service's Logs tab is its stack's Logs tab (spec 046 R4), over the stack the layout found.
// With a log store (spec 061) it reads the store, with "Live from the runtime" for the stack's view.
export function meta() {
  return [{ title: "Service logs - infra-plane" }];
}

export default function ServiceLogsTab() {
  const { name, stack, logStore } = useOutletContext<ServiceLayoutData>();
  if (logStore) {
    return (
      <StoreOrRuntimeLogs
        entity={`service:${name}`}
        storeName={logStore.name}
        runtime={
          stack?.host.capabilities.logs ? (
            <StackLogs host={stack.host} detail={stack.detail} />
          ) : null
        }
      />
    );
  }
  if (!stack) {
    return (
      <p className="text-sm text-muted-foreground">No runtime host reports this service's stack.</p>
    );
  }
  return <StackLogs host={stack.host} detail={stack.detail} />;
}
