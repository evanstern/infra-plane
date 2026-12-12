import { Popover as Primitive } from "radix-ui";
import type * as React from "react";
import { cn } from "../../lib/utils";

// shadcn-style wrapper over the Radix popover: a button that opens a floating panel. Focus moves
// into the panel, Escape closes it and returns focus to the trigger. Colours come from the theme
// tokens (popover), never literals.

const Popover = Primitive.Root;
const PopoverTrigger = Primitive.Trigger;
const PopoverAnchor = Primitive.Anchor;

function PopoverContent({
  className,
  sideOffset = 6,
  align = "start",
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        data-slot="popover-content"
        sideOffset={sideOffset}
        align={align}
        className={cn(
          "z-[70] w-auto rounded-md border bg-popover p-3 text-popover-foreground shadow-md outline-none",
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
