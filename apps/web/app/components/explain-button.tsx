import { Button } from "@infra-plane/ui/components/ui/button";
import { DropdownMenuItem } from "@infra-plane/ui/components/ui/dropdown-menu";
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

/**
 * "Explain this <kind>" as an item of the head's Actions menu (spec 142): hands the assistant the
 * same question the button did. Absent where there is no assistant or on the Ask screen. `openerRef`
 * is the menu's trigger, so the panel returns focus there when it closes.
 */
export function ExplainMenuItem({
  kind,
  name,
  label,
  openerRef,
}: {
  kind: ExplainKind;
  name: string;
  label: string;
  openerRef?: React.RefObject<HTMLElement | null>;
}) {
  const assistant = useOptionalAssistant();
  if (!assistant || assistant.askScreen) return null;
  return (
    <DropdownMenuItem
      onSelect={() => assistant.askText(explainPrompt(kind, name), openerRef?.current)}
    >
      <Sparkles aria-hidden className="size-4" />
      {label}
    </DropdownMenuItem>
  );
}
