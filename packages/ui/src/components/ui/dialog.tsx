import { Dialog as Primitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils";

// A centred modal dialog over the Radix dialog: focus is trapped, Escape closes it, the page behind
// is inert, and the title names it (visually hidden). Used for the command bar.
// It stacks above the assistant sheet. Colours come from the theme tokens.

const Dialog = Primitive.Root;
const DialogTrigger = Primitive.Trigger;
const DialogClose = Primitive.Close;

function DialogContent({
  className,
  children,
  title,
  description,
  ...props
}: Omit<React.ComponentProps<typeof Primitive.Content>, "title"> & {
  title: string;
  description?: string;
}) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay
        data-slot="dialog-overlay"
        className="fixed inset-0 z-[60] bg-foreground/30"
      />
      <Primitive.Content
        data-slot="dialog-content"
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed top-[12vh] left-1/2 z-[70] flex max-h-[70vh] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-bg-panel shadow-pop outline-none",
          className,
        )}
        {...props}
      >
        <Primitive.Title className="sr-only">{title}</Primitive.Title>
        {description ? (
          <Primitive.Description className="sr-only">{description}</Primitive.Description>
        ) : null}
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export { Dialog, DialogClose, DialogContent, DialogTrigger };
