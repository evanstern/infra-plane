import { useOutletContext } from "react-router";

/** What the Inbox layout hands the evidence route: a reload of the list and a message to show. */
export interface InboxOutletContext {
  /** Reloads the list and the Quiet panel, and tells the top bar the count changed. */
  refresh: () => Promise<void>;
  /** A line under the list heading ("Snoozed ... until ..."), with an optional Undo. */
  notify: (notice: { text: string; undoId?: string } | null) => void;
}

export function useInboxOutlet(): InboxOutletContext {
  return useOutletContext<InboxOutletContext>();
}
