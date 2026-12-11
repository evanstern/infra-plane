import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { ChevronDown, User } from "lucide-react";
import { Link } from "react-router";
import { userMenuEntries } from "~/lib/user-menu";

/**
 * The user menu (SPEC 5.4): opens from the operator's name and holds the built pages of the
 * registry, then Sign out, which is a form post as it always was. Under 700 px the name gives way
 * to an icon; the accessible name stays.
 */
export function UserMenu({ displayName, csrf }: { displayName: string; csrf: string | null }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Account menu, ${displayName}`}
          className="max-w-48"
        >
          <span className="hidden min-w-0 nav:inline-flex">
            <ActorTag kind="operator" name={displayName} className="min-w-0" />
          </span>
          <User aria-hidden className="size-4 nav:hidden" />
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {userMenuEntries().map((entry) => (
          <DropdownMenuItem key={entry.id} asChild>
            <Link to={entry.to}>{entry.label}</Link>
          </DropdownMenuItem>
        ))}
        <form method="post" action="/auth/sign-out">
          <input type="hidden" name="csrf" value={csrf ?? ""} />
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full text-left">
              Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
