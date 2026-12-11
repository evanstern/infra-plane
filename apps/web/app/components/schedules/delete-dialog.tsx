import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";

/** Deleting has no inverse (spec 047 D9), so the UI asks first. */
export function DeleteDialog({
  title,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={title !== null} onOpenChange={(open) => (open ? undefined : onCancel())}>
      <DialogContent
        title="Delete schedule"
        description={`Delete the schedule ${title ?? ""}`}
        className="top-[20vh] max-w-md"
      >
        <div className="grid gap-4 p-4">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">Delete {title}?</h2>
          <p className="text-sm">
            It stops running at once. Its past runs stay on the Timeline. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
              Delete schedule
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
