// The Declare incident dialog (spec 066 D2): from any Inbox item, and from an alert group's
// suggestion (D3). It names what will be grouped before it writes anything, like every record
// write; the title and severity are the operator's. Nothing is created until Declare is pressed.
import type { AlertSeverity } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useEffect, useId, useState } from "react";
import { checkTitle, SEVERITY_OPTIONS } from "~/lib/incidents";

const selectClass =
  "h-9 w-40 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export function DeclareIncidentDialog({
  open,
  onOpenChange,
  itemTitle,
  entityName,
  defaultSeverity,
  onDeclare,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The title of the Inbox item the incident comes from; also the title's first suggestion. */
  itemTitle: string;
  /** The item's entity, which becomes the incident's. Null when the item has none. */
  entityName: string | null;
  defaultSeverity: AlertSeverity;
  /** Resolves when declared (the caller navigates); a rejection's message shows in the dialog. */
  onDeclare: (input: { title: string; severity: AlertSeverity }) => Promise<void>;
}) {
  const id = useId();
  const [title, setTitle] = useState(itemTitle);
  const [severity, setSeverity] = useState<AlertSeverity>(defaultSeverity);
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(itemTitle);
    setSeverity(defaultSeverity);
    setProblem(null);
    setFailure(null);
  }, [open, itemTitle, defaultSeverity]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const checked = checkTitle(title);
    if (!checked.ok) {
      setProblem(checked.error);
      return;
    }
    setProblem(null);
    setFailure(null);
    setBusy(true);
    try {
      await onDeclare({ title: checked.value, severity });
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Declare incident"
        description="Declare an incident from this item"
        className="top-[20vh] max-w-lg"
      >
        <form aria-label="Declare incident" noValidate onSubmit={submit} className="grid gap-4 p-4">
          <h2 className="text-lg font-semibold">Declare incident</h2>
          <p className="text-sm">
            This groups <span className="font-medium">{itemTitle}</span>
            {entityName ? (
              <>
                {" "}
                and <span className="mono">{entityName}</span>
              </>
            ) : null}{" "}
            under a new incident. Nothing changes on any host. Undo removes the incident while it
            has no notes and no plans.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-title`}>Title</Label>
            <Input
              id={`${id}-title`}
              value={title}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${id}-title-err` : undefined}
              onChange={(e) => setTitle(e.target.value)}
            />
            {problem ? (
              <p id={`${id}-title-err`} className="text-sm text-destructive">
                {problem}
              </p>
            ) : null}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-severity`}>Severity</Label>
            <select
              id={`${id}-severity`}
              className={selectClass}
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AlertSeverity)}
            >
              {SEVERITY_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Declare
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
