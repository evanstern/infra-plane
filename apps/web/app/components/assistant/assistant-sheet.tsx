import { useAssistant } from "./assistant-provider";

/**
 * The minimised sheet (SPEC 11.12): a bar above the tab bar naming the view. Tapping it restores
 * the sheet with the conversation where it was. It exists only while a conversation has turns; an
 * empty panel closes fully instead (the provider decides).
 */
export function MinimisedBar() {
  const { sheet, open, minimised, view, restore } = useAssistant();
  if (!(sheet && open && minimised)) return null;
  return (
    <button
      type="button"
      data-slot="assistant-bar"
      onClick={restore}
      className="fixed inset-x-0 bottom-12 z-40 flex h-11 items-center gap-2 border-y bg-bg-panel px-3.5 text-left text-sm font-medium text-fg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="min-w-0 truncate">Assistant · {view.name}</span>
    </button>
  );
}
