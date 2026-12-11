import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils";

// A side sheet over the Radix dialog: focus is trapped, Escape closes it, and the title names it.
// Used for the estate tree drawer. Colours come from the theme tokens.

const Sheet = Primitive.Root;
const SheetTrigger = Primitive.Trigger;
const SheetClose = Primitive.Close;

function SheetContent({
  className,
  children,
  title,
  description,
  ...props
}: Omit<React.ComponentProps<typeof Primitive.Content>, "title"> & {
  /** The visible heading, which also names the dialog. */
  title: string;
  description?: string;
}) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay
        data-slot="sheet-overlay"
        className="fixed inset-0 z-40 bg-[color-mix(in_srgb,var(--fg)_30%,transparent)]"
      />
      <Primitive.Content
        data-slot="sheet-content"
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r bg-[var(--bg-sidebar)] shadow-lg outline-none",
          className,
        )}
        {...props}
      >
        <div className="flex h-12 flex-none items-center justify-between border-b px-3">
          <Primitive.Title className="text-sm font-semibold">{title}</Primitive.Title>
          <Primitive.Close
            aria-label={`Close ${title}`}
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 outline-none"
          >
            <X aria-hidden className="size-4" />
          </Primitive.Close>
        </div>
        {description ? (
          <Primitive.Description className="sr-only">{description}</Primitive.Description>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export { Sheet, SheetClose, SheetContent, SheetTrigger };
