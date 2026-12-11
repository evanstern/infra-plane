import { Button } from "@infra-plane/ui/components/ui/button";
import { Sheet, SheetContent } from "@infra-plane/ui/components/ui/sheet";
import { TreeDeciduous } from "lucide-react";
import { createContext, useContext } from "react";
import type { TreeNode } from "~/lib/tree";
import { EstateTree } from "./estate-tree";

/** The estate tree as a drawer, for widths where the column is hidden (SPEC 5.5, 5.6). */
export function TreeDrawer({
  tree,
  open,
  onOpenChange,
}: {
  tree: TreeNode | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title="Estate">
        {tree ? (
          <EstateTree tree={tree} onNavigate={() => onOpenChange(false)} />
        ) : (
          <p className="p-3 text-sm text-muted-foreground">Loading...</p>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Lets a page open the drawer without owning its state. The shell provides it. */
export const TreeDrawerContext = createContext<{ open: () => void } | null>(null);

/** The Tree button that sits before an estate page's breadcrumb; shown under 1000 px only. */
export function TreeButton() {
  const drawer = useContext(TreeDrawerContext);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="tree:hidden"
      onClick={() => drawer?.open()}
    >
      <TreeDeciduous aria-hidden className="size-4" />
      Tree
    </Button>
  );
}
