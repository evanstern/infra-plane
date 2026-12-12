// The Run dialog (spec 118 D3, D8): one field per declared parameter, `entity` filled when the
// run starts from an entity's Docs tab. Starting a run only records it; nothing runs until the
// operator runs a step.
import type { RunbookParamView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useEffect, useId, useState } from "react";

export function RunDialog({
  open,
  onOpenChange,
  title,
  params,
  entity,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  params: readonly RunbookParamView[];
  /** The entity the run starts from, for example `vm:9004`; fills the `entity` parameter. */
  entity: string | null;
  /** Resolves when the run is recorded (the caller navigates); a rejection shows in the dialog. */
  onStart: (values: Record<string, string>) => Promise<void>;
}) {
  const id = useId();
  const initial = () =>
    Object.fromEntries(
      params.map((p) => [p.name, p.name === "entity" && entity ? entity : (p.default ?? "")]),
    );
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the dialog opens
  useEffect(() => {
    if (!open) return;
    setValues(initial());
    setFailure(null);
    setBusy(false);
  }, [open]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    setBusy(true);
    try {
      const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== ""));
      await onStart(filled);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Run runbook"
        description={`Start a run of ${title}`}
        className="top-[20vh] max-w-lg"
      >
        <form aria-label="Run runbook" noValidate onSubmit={submit} className="grid gap-4 p-4">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">Run {title}</h2>
          <p className="text-sm">
            This records a run pinned to the version you see now. Nothing runs until you run each
            step, and a step that changes something shows what it will do first.
          </p>
          {params.map((p) => (
            <div key={p.name} className="grid gap-1.5">
              <Label htmlFor={`${id}-${p.name}`}>{p.name}</Label>
              <Input
                id={`${id}-${p.name}`}
                value={values[p.name] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [p.name]: e.target.value }))}
              />
              {p.description ? (
                <p className="text-sm text-muted-foreground">{p.description}</p>
              ) : null}
            </div>
          ))}
          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Start run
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
