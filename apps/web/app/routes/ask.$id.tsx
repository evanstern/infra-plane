import { QaConversation } from "~/components/qa-conversation";
import type { Route } from "./+types/ask.$id";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Ask - infra-plane" }];
}

export default function AskConversationPage({ params }: Route.ComponentProps) {
  return <QaConversation conversationId={params.id} />;
}
