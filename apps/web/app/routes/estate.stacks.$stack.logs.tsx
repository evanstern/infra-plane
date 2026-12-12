import { useOutletContext } from "react-router";
import { StackLogs } from "~/components/stack-logs";
import type { StackLayoutData } from "~/lib/stack-layout";
import { stackTabView } from "~/lib/views";

export const handle = { view: stackTabView("logs") };

// The stack's Logs tab (spec 044, US2). The body is shared with the service page's Logs tab.
export function meta() {
  return [{ title: "Stack logs - infra-plane" }];
}

export default function StackLogsTab() {
  const { host, detail } = useOutletContext<StackLayoutData>();
  return <StackLogs host={host} detail={detail} />;
}
