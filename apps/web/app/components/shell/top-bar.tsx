import { CountText } from "@infra-plane/ui/components/ds/count-text";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { cn } from "@infra-plane/ui/lib/utils";
import { ChevronDown } from "lucide-react";
import { Link } from "react-router";
import { availableSections, type Section, type SectionId } from "~/lib/sections";

/** What each count counts, as the accessible name says it (SPEC 5.3). */
const COUNT_PHRASES: Partial<Record<SectionId, (n: number) => string>> = {
  inbox: (n) => `${n} ${n === 1 ? "item needs" : "items need"} you`,
  plans: (n) => `${n} ${n === 1 ? "plan" : "plans"} pending`,
  agents: (n) => `${n} ${n === 1 ? "run needs" : "runs need"} input`,
};

export type SectionCounts = Partial<Record<SectionId, number | null>>;

/** A section's label, with its count as text when there is one. A count that did not load is null. */
export function SectionLabel({ section, counts }: { section: Section; counts: SectionCounts }) {
  const count = counts[section.id];
  const describe = COUNT_PHRASES[section.id];
  if (count === null || count === undefined || !describe) return <>{section.label}</>;
  return <CountText label={section.label} count={count} describe={describe} />;
}

const linkClass =
  "shrink-0 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none hover:bg-[var(--bg-hover)] hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50";
const currentClass = "bg-[var(--bg-selected)] text-foreground";

/**
 * The top bar (SPEC 5.3). From 1280 px every available link shows. From 700 to 1279 the Inbox link
 * stays and the others become one menu button, labelled with the current section or "More", with
 * no counts on the button (the menu's own rows carry them). Under 700 px the bottom tab bar takes
 * over and this bar is hidden.
 */
export function TopBar({ current, counts }: { current: SectionId | null; counts: SectionCounts }) {
  const sections = availableSections();
  const inbox = sections.find((s) => s.id === "inbox");
  const others = sections.filter((s) => s.id !== "inbox");
  const currentOther = others.find((s) => s.id === current);
  return (
    <>
      <nav aria-label="Main" className="hidden items-center gap-1 xl:flex">
        {sections.map((s) => (
          <Link
            key={s.id}
            to={s.to}
            title={s.description}
            aria-current={s.id === current ? "page" : undefined}
            className={cn(linkClass, s.id === current && currentClass)}
          >
            <SectionLabel section={s} counts={counts} />
          </Link>
        ))}
      </nav>
      <nav aria-label="Main (compact)" className="hidden items-center gap-1 nav:flex xl:hidden">
        {inbox ? (
          <Link
            to={inbox.to}
            aria-current={inbox.id === current ? "page" : undefined}
            className={cn(linkClass, inbox.id === current && currentClass)}
          >
            <SectionLabel section={inbox} counts={counts} />
          </Link>
        ) : null}
        {others.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cn(currentOther && currentClass)}
              >
                {currentOther ? currentOther.label : "More"}
                <ChevronDown aria-hidden className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {others.map((s) => (
                <DropdownMenuItem key={s.id} asChild>
                  <Link
                    to={s.to}
                    title={s.description}
                    aria-current={s.id === current ? "page" : undefined}
                  >
                    <SectionLabel section={s} counts={counts} />
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </nav>
    </>
  );
}

/** Under 700 px the section links live in a bottom tab bar (SPEC 5.6). */
export function BottomTabs({
  current,
  counts,
}: {
  current: SectionId | null;
  counts: SectionCounts;
}) {
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-background nav:hidden"
    >
      {availableSections().map((s) => (
        <Link
          key={s.id}
          to={s.to}
          title={s.description}
          aria-current={s.id === current ? "page" : undefined}
          className={cn(
            "flex h-12 flex-1 items-center justify-center text-sm font-medium text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            s.id === current && "bg-[var(--bg-selected)] text-foreground",
          )}
        >
          <SectionLabel section={s} counts={counts} />
        </Link>
      ))}
    </nav>
  );
}
