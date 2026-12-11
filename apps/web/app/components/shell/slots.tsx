// Named header slots (spec 032 D10). Rendered empty now: the command bar (TASK-100) and the
// Assistant button (TASK-99) fill their slot without moving anything. An empty slot is an empty
// element: no text, no children, no size.

export function CommandBarSlot({ children }: { children?: React.ReactNode }) {
  return (
    <div data-slot="command-bar" className="min-w-0 flex-1 empty:hidden max-w-xl">
      {children}
    </div>
  );
}

export function AssistantSlot({ children }: { children?: React.ReactNode }) {
  return (
    <div data-slot="assistant" className="flex-none empty:hidden">
      {children}
    </div>
  );
}
