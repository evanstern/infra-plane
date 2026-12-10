import { AskScreen } from "~/components/ask-screen";
import type { Route } from "./+types/ask";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Ask - infra-plane" }];
}

export default function AskPage() {
  return <AskScreen conversationId={null} />;
}
