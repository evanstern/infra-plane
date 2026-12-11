// The one selection a page can hand the assistant (spec 042): the Inbox item the operator, or the
// assistant through `ui.select`, picked in the list. It is the only thing the prompt field's
// context chip shows (ADR-0025 item 9). Module-level so the panel, above the routes, can read it.
import { useSyncExternalStore } from "react";

export interface AssistSelection {
  /** The page that set it, so another page never inherits it. */
  owner: "inbox";
  id: string;
  /** The chip's label, for example "item: Disk pressure on vm-example-03". */
  label: string;
}

let current: AssistSelection | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

export const getAssistSelection = (): AssistSelection | null => current;

export function setAssistSelection(next: AssistSelection | null): void {
  if (
    current?.id === next?.id &&
    current?.owner === next?.owner &&
    current?.label === next?.label
  ) {
    return;
  }
  current = next;
  emit();
}

export function useAssistSelection(): AssistSelection | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}
