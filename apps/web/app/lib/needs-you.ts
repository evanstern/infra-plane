// "Needs you" on an entity head (spec 142): the entity's open Inbox items, read through the Inbox
// list filtered by entity. A failed read shows nothing: the head never blocks on the Inbox.
import { getInbox, type InboxItem } from "~/lib/api";

/** How many items the head lists before pointing at the Inbox for the rest. */
export const NEEDS_YOU_MAX = 3;

/** The open items for one entity key (`vm:9001`), most urgent group first; [] on any failure. */
export async function loadNeedsYou(entity: string): Promise<InboxItem[]> {
  try {
    const list = await getInbox(entity);
    return list.groups.flatMap((g) => g.items);
  } catch {
    return [];
  }
}
