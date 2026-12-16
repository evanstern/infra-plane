// The open-run guard (spec 152, P7): pressing Start while the runbook has an open run asks to
// continue that run first, so a second run is never started by accident.
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";

export function OpenRunDialog({
  open,
  onOpenChange,
  step,
  total,
  onContinue,
  onStartNew,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The 1-based step the open run waits on; null when it waits on no single step. */
  step: number | null;
  total: number;
  onContinue: () => void;
  onStartNew: () => void;
}) {
  const text =
    step === null
      ? "A run of this runbook is open. Continue it?"
      : `A run of this runbook is open: step ${step} of ${total} waits for you. Continue it?`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="A run is open"
        description="This runbook has a run that is not finished"
        className="top-[20vh] max-w-lg"
      >
        <div className="grid gap-4 p-4">
          <p className="m-0 text-sm">{text}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={onContinue}>
              Continue the open run
            </Button>
            <Button type="button" variant="outline" onClick={onStartNew}>
              Start a new run
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
