import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useId, useState } from "react";
import { checkReason, checkUntil } from "~/lib/inbox";

export type Disposition =
  | { kind: "snooze"; reason: string; until: string }
  | { kind: "dismiss"; reason: string };

/**
 * The snooze and dismiss forms (additions §4.3): a reason, and for a snooze an end time; Confirm
 * and Cancel. It checks what it can before it sends anything; the server has the last word and its
 * refusal comes back through `error`.
 */
export function DispositionForm({
  mode,
  busy = false,
  error = null,
  now = Date.now,
  onSubmit,
  onCancel,
}: {
  mode: "snooze" | "dismiss";
  busy?: boolean;
  error?: string | null;
  /** The clock; a test passes its own. */
  now?: () => number;
  onSubmit: (disposition: Disposition) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("");
  const [problems, setProblems] = useState<{ reason?: string; until?: string }>({});
  const title = mode === "snooze" ? "Snooze" : "Dismiss";

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const r = checkReason(reason);
    const u = mode === "snooze" ? checkUntil(until, now()) : null;
    const next = {
      ...(r.ok ? {} : { reason: r.error }),
      ...(u && !u.ok ? { until: u.error } : {}),
    };
    setProblems(next);
    if (!r.ok || (u && !u.ok)) return;
    onSubmit(
      mode === "snooze" && u?.ok
        ? { kind: "snooze", reason: r.value, until: u.value }
        : { kind: "dismiss", reason: r.value },
    );
  }

  return (
    <form
      aria-label={title}
      noValidate
      onSubmit={submit}
      className="grid max-w-xl gap-3 rounded-md border bg-card p-3"
    >
      <p className="text-sm text-fg-muted">
        {mode === "snooze"
          ? "The item hides until the end time, then returns to its group."
          : "The item hides until the facts it rests on change."}
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-reason`}>Reason</Label>
        <Textarea
          id={`${id}-reason`}
          rows={2}
          value={reason}
          aria-invalid={problems.reason ? true : undefined}
          aria-describedby={problems.reason ? `${id}-reason-err` : undefined}
          onChange={(e) => setReason(e.target.value)}
        />
        {problems.reason ? (
          <p id={`${id}-reason-err`} className="text-sm text-destructive">
            {problems.reason}
          </p>
        ) : null}
      </div>
      {mode === "snooze" ? (
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-until`}>Snooze until</Label>
          <Input
            id={`${id}-until`}
            type="datetime-local"
            className="w-60"
            value={until}
            aria-invalid={problems.until ? true : undefined}
            aria-describedby={problems.until ? `${id}-until-err` : undefined}
            onChange={(e) => setUntil(e.target.value)}
          />
          {problems.until ? (
            <p id={`${id}-until-err`} className="text-sm text-destructive">
              {problems.until}
            </p>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Confirm
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
