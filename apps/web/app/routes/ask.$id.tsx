import { AskScreen } from "~/components/ask-screen";
import type { Route } from "./+types/ask.$id";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Ask - infra-plane" }];
}

export default function AskConversationPage({ params }: Route.ComponentProps) {
  return <AskScreen conversationId={params.id} />;
}
