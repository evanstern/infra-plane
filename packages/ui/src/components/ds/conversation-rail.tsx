import { Plus, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

/** One conversation in the rail. The caller formats `age` and `turns`, so this stays presentational. */
export interface RailItem {
  id: string;
  href: string;
  /** The first question. */
  title: string;
  /** For example "Yesterday". */
  age: string;
  /** For example "3 turns". */
  turns: string;
}

/** What the caller's link component receives. The caller renders it with its router's link. */
export interface RailLinkProps {
  href: string;
  className: string;
  children: ReactNode;
  "aria-current"?: "page";
}

const ITEM_CLASS =
  "grid gap-px rounded-md border-l-[3px] border-transparent px-2.5 py-2 text-fg no-underline outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-ring aria-[current=page]:bg-bg-selected";
const BUTTON_CLASS =
  "inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border-strong bg-bg px-3 text-sm font-medium text-fg no-underline outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The History rail of the Ask screen: a New conversation link, the recent conversations (newest
 * first, as the caller sorts them), the current one marked `aria-current="page"`, and a link to
 * the full list. It does not import the router: `renderLink` draws every link.
 */
export function ConversationRail({
  items,
  currentId,
  loading = false,
  error = null,
  newHref,
  allHref,
  renderLink,
  label = "Conversation history",
  className,
}: {
  items: readonly RailItem[];
  currentId: string | null;
  loading?: boolean;
  /** A short line shown when the list could not be loaded; the rest of the screen still works. */
  error?: string | null;
  newHref: string;
  allHref: string;
  renderLink: (props: RailLinkProps) => ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <nav
      aria-label={label}
      data-slot="conversation-rail"
      className={cn("flex min-h-0 flex-col gap-2.5 overflow-y-auto p-3", className)}
    >
      <h2 className="text-xs font-semibold tracking-wide text-fg-muted uppercase">Conversations</h2>
      {renderLink({
        href: newHref,
        className: BUTTON_CLASS,
        children: (
          <>
            <Plus aria-hidden="true" className="size-4" />
            New conversation
          </>
        ),
      })}
      {error ? (
        <p role="status" className="text-sm text-destructive" data-slot="rail-error">
          {error}
        </p>
      ) : loading && items.length === 0 ? (
        <p className="text-sm text-fg-muted" data-slot="rail-loading">
          Loading...
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-fg-muted" data-slot="rail-empty">
          No conversations yet.
        </p>
      ) : (
        <ul className="m-0 grid list-none gap-0.5 p-0">
          {items.map((item) => (
            <li key={item.id} data-slot="rail-item">
              {renderLink({
                href: item.href,
                className: ITEM_CLASS,
                "aria-current": item.id === currentId ? "page" : undefined,
                children: (
                  <>
                    <span
                      className={cn(
                        "truncate text-base font-medium",
                        item.id === currentId && "font-semibold",
                      )}
                    >
                      {item.title}
                    </span>
                    <span className="text-sm text-fg-muted">
                      {item.age}, {item.turns}
                    </span>
                  </>
                ),
              })}
            </li>
          ))}
        </ul>
      )}
      {renderLink({
        href: allHref,
        className: "text-sm font-medium text-fg-accent underline-offset-4 hover:underline",
        children: "All conversations",
      })}
    </nav>
  );
}

/**
 * The rail on a narrow screen: the same content in a modal dialog behind a labelled button. Radix
 * traps focus, closes on Escape and returns focus to the button. The caller controls `open`, so it
 * can close the dialog when a link is followed.
 */
export function ConversationRailDialog({
  open,
  onOpenChange,
  triggerLabel = "Conversations",
  title = "Conversations",
  triggerClassName,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerLabel?: string;
  title?: string;
  triggerClassName?: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          data-slot="rail-toggle"
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-border-strong bg-bg px-3 text-sm font-medium text-fg outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring",
            triggerClassName,
          )}
        >
          {triggerLabel}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-bg-sunken/70" />
        <Dialog.Content
          data-slot="rail-dialog"
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,88vw)] flex-col border-r border-border-strong bg-bg-panel shadow-pop outline-none"
        >
          <div className="flex items-center justify-between border-b px-3 py-2">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="inline-flex size-8 items-center justify-center rounded-md outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
