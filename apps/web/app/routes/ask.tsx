import { QaConversation } from "~/components/qa-conversation";
import type { Route } from "./+types/ask";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Ask - infra-plane" }];
}

export default function AskPage() {
  return <QaConversation conversationId={null} />;
}
