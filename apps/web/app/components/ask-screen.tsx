import {
  ConversationRail,
  ConversationRailDialog,
  type RailLinkProps,
} from "@infra-plane/ui/components/ds/conversation-rail";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { useOptionalAssistant } from "~/components/assistant/assistant-provider";
import { QaConversation } from "~/components/qa-conversation";
import { useRailConversations } from "~/lib/qa-rail";

/** The History rail layout of the Ask screen: the rail, then the conversation with its docked prompt. */
export function AskScreen({ conversationId }: { conversationId: string | null }) {
  const { items, status, refresh } = useRailConversations();
  const assistant = useOptionalAssistant();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  // Following a link in the dialog (or moving the address any other way) closes it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pathname is the trigger
  useEffect(() => setOpen(false), [pathname]);

  const rail = (closeOnFollow: boolean) => (
    <ConversationRail
      items={items}
      currentId={conversationId}
      loading={status === "loading"}
      error={status === "error" ? "Conversations could not be loaded." : null}
      newHref="/ask"
      allHref="/conversations"
      renderLink={({ href, children, ...rest }: RailLinkProps) => (
        <Link to={href} onClick={closeOnFollow ? () => setOpen(false) : undefined} {...rest}>
          {children}
        </Link>
      )}
    />
  );

  return (
    <div className="grid h-full min-h-0 md:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="hidden min-h-0 border-r bg-bg-sidebar md:flex md:flex-col">
        {rail(false)}
      </aside>
      <QaConversation
        conversationId={conversationId}
        onTurnClaimed={refresh}
        incoming={assistant?.pendingAsk ?? null}
        onIncomingTaken={assistant?.consumeAsk}
        railToggle={
          <div className="md:hidden">
            <ConversationRailDialog open={open} onOpenChange={setOpen}>
              {rail(true)}
            </ConversationRailDialog>
          </div>
        }
      />
    </div>
  );
}
