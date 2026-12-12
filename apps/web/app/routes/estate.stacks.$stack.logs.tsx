import { useOutletContext } from "react-router";
import { StoreOrRuntimeLogs } from "~/components/logs/store-logs";
import { StackLogs } from "~/components/stack-logs";
import type { StackLayoutData } from "~/lib/stack-layout";
import { stackTabView } from "~/lib/views";

export const handle = { view: stackTabView("logs") };

// The stack's Logs tab (spec 044, US2). With a log store (spec 061) it reads the store and keeps
// the runtime's view behind "Live from the runtime"; without one it is the runtime's view as built.
// The body is shared with the service page's Logs tab.
export function meta() {
  return [{ title: "Stack logs - infra-plane" }];
}

export default function StackLogsTab() {
  const { host, detail, key, logStore } = useOutletContext<StackLayoutData>();
  if (!logStore) return <StackLogs host={host} detail={detail} />;
  return (
    <StoreOrRuntimeLogs
      entity={`stack:${key}`}
      storeName={logStore.name}
      runtime={host.capabilities.logs ? <StackLogs host={host} detail={detail} /> : null}
    />
  );
}
