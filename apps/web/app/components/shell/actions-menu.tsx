import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";

/**
 * The entity head's Actions menu (spec 142): a Radix dropdown whose trigger names the entity, so a
 * screen reader hears "Actions for <name>". Its items are the caller's `DropdownMenuItem`s; every
 * one does what its old button did. `data-run-menu` lets a `?run=` request land focus on the menu
 * when the action it names is inside it.
 */
export function ActionsMenu({
  name,
  triggerRef,
  children,
}: {
  name: string;
  triggerRef?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          size="sm"
          variant="outline"
          data-run-menu=""
          aria-label={`Actions for ${name}`}
        >
          Actions
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
