import { ActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { ChevronDown, User } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getAuthzMe } from "~/lib/api";
import { userMenuEntries } from "~/lib/user-menu";

/**
 * The user menu (SPEC 5.4): opens from the operator's name and holds the built pages of the
 * registry, then Sign out, which is a form post as it always was. Under 700 px the name gives way
 * to an icon; the accessible name stays.
 */
export function UserMenu({ displayName, csrf }: { displayName: string; csrf: string | null }) {
  // Settings and Agent keys are for owners (ADR-0100 D6): the links go for everyone else. When the
  // question cannot be answered the links stay; the server refuses what the person may not do.
  const [owner, setOwner] = useState(true);
  useEffect(() => {
    let live = true;
    getAuthzMe().then(
      (me) => live && setOwner(me.settings),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const entries = userMenuEntries().filter(
    (e) => owner || (e.id !== "settings" && e.id !== "agent-keys"),
  );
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
        {entries.map((entry) => (
          <DropdownMenuItem key={entry.id} asChild>
            <Link to={entry.to}>{entry.label}</Link>
          </DropdownMenuItem>
        ))}
        <form method="post" action="/auth/sign-out">
          <input type="hidden" name="csrf" value={csrf ?? ""} />
          {/* Keep the menu open on select: closing it unmounts the form before the click submits it. */}
          <DropdownMenuItem asChild onSelect={(e) => e.preventDefault()}>
            <button type="submit" className="w-full text-left">
              Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
