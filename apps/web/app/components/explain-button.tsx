import { Button } from "@infra-plane/ui/components/ui/button";
import { Sparkles } from "lucide-react";
import { useOptionalAssistant } from "~/components/assistant/assistant-provider";
import { type ExplainKind, explainPrompt } from "~/lib/explain";

/**
 * "Explain <name>": hands the assistant a question about this entity and opens the panel. Absent
 * where there is no assistant (outside the shell) or on the Ask screen, which has no panel.
 */
export function ExplainButton({ kind, name }: { kind: ExplainKind; name: string }) {
  const assistant = useOptionalAssistant();
  if (!assistant || assistant.askScreen) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={(e) => assistant.askText(explainPrompt(kind, name), e.currentTarget)}
    >
      <Sparkles aria-hidden className="size-4" />
      Explain {name}
    </Button>
  );
}
