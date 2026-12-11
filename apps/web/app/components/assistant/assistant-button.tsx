import { Button } from "@infra-plane/ui/components/ui/button";
import { Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";
import { useOptionalAssistant } from "./assistant-provider";

const ASK_HINT_ID = "assistant-ask-hint";

/**
 * The Assistant button in the header's slot and the Ctrl or Cmd+J shortcut (SPEC 11.1, spec 033
 * D8, D9). Both toggle the one panel; on the Ask screen, where the conversation is already full
 * size, the button is disabled and says why, and the shortcut does nothing.
 */
export function AssistantButton() {
  const assistant = useOptionalAssistant();
  const button = useRef<HTMLButtonElement>(null);
  const toggle = assistant?.toggle;
  const askScreen = assistant?.askScreen ?? false;

  useEffect(() => {
    if (!toggle) return;
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "j")
        return;
      if (askScreen) return;
      e.preventDefault();
      const active = document.activeElement;
      const opener =
        active instanceof HTMLElement && active !== document.body ? active : button.current;
      toggle?.(opener);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, askScreen]);

  if (!assistant) return null;
  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="outline"
        size="sm"
        data-testid="assistant-button"
        aria-expanded={assistant.open && !assistant.minimised}
        aria-controls="assistant-panel"
        aria-keyshortcuts="Control+J Meta+J"
        aria-describedby={askScreen ? ASK_HINT_ID : undefined}
        disabled={askScreen}
        title="Assistant (Ctrl or Cmd+J)"
        onClick={(e) => assistant.toggle(e.currentTarget)}
      >
        <Sparkles aria-hidden="true" className="size-4" />
        <span className="max-nav:sr-only">Assistant</span>
      </Button>
      {askScreen ? (
        <span id={ASK_HINT_ID} className="sr-only">
          The conversation is open full size here
        </span>
      ) : null}
    </>
  );
}
