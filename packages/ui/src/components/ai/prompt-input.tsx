// Prompt Input pattern, after AI Elements' Prompt Input (Radix variant, hand-written). A form with
// a growing text box, a footer and a submit button. Ctrl or Cmd+Enter submits. Attachments and
// model pickers are not used and are left out. Presentational: no `ai` import.
import { ArrowUp } from "lucide-react";
import type { ComponentProps, KeyboardEvent } from "react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

export function PromptInput({ className, ...props }: ComponentProps<"form">) {
  return (
    <form
      data-slot="prompt-input"
      className={cn("grid gap-2", className)}
      // The form's own submit handler runs; nothing here submits to a URL.
      {...props}
    />
  );
}

/** The text box. Ctrl or Cmd+Enter submits the form that holds it. */
export function PromptInputTextarea({ onKeyDown, ...props }: ComponentProps<typeof Textarea>) {
  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  }
  return <Textarea data-slot="prompt-input-textarea" onKeyDown={handleKeyDown} {...props} />;
}

export function PromptInputFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-footer"
      className={cn("flex items-center justify-between gap-3", className)}
      {...props}
    />
  );
}

export function PromptInputTools({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-input-tools"
      className={cn("flex items-center gap-3", className)}
      {...props}
    />
  );
}

/** The submit button. Its text is its accessible name: pass the label as children. */
export function PromptInputSubmit({
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "type">) {
  return (
    <Button type="submit" data-slot="prompt-input-submit" {...props}>
      <ArrowUp aria-hidden="true" className="size-4" />
      {children}
    </Button>
  );
}
