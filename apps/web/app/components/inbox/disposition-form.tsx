import { Button } from "@infra-plane/ui/components/ui/button";
import { Calendar } from "@infra-plane/ui/components/ui/calendar";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@infra-plane/ui/components/ui/popover";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useId, useState } from "react";
import { checkReason, checkUntil } from "~/lib/inbox";
import { pickedUntil, quickChoices, safeZone, todayIn, untilText } from "~/lib/snooze";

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
  timeZone = "UTC",
  onSubmit,
  onCancel,
}: {
  mode: "snooze" | "dismiss";
  busy?: boolean;
  error?: string | null;
  /** The clock; a test passes its own. */
  now?: () => number;
  /** The deployment time zone: "Next week" and the picked time are wall times in it. */
  timeZone?: string;
  onSubmit: (disposition: Disposition) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  // The one end time every path sets: an ISO time with an offset, or "" while none is chosen.
  const [until, setUntil] = useState("");
  const [choice, setChoice] = useState<string | null>(null);
  const zone = safeZone(timeZone);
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
          <Label id={`${id}-until-label`}>Snooze until</Label>
          <fieldset
            aria-labelledby={`${id}-until-label`}
            aria-describedby={problems.until ? `${id}-until-err` : undefined}
            className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0"
          >
            {quickChoices(now(), zone).map((q) => (
              <Button
                key={q.id}
                type="button"
                size="sm"
                variant={choice === q.id ? "default" : "outline"}
                aria-pressed={choice === q.id}
                onClick={() => {
                  // From the clock at the click, not at the render.
                  const fresh = quickChoices(now(), zone).find((c) => c.id === q.id);
                  setUntil((fresh ?? q).until);
                  setChoice(q.id);
                }}
              >
                {q.label}
              </Button>
            ))}
            <TimePicker
              pressed={choice === "picked"}
              zone={zone}
              nowMs={now()}
              onPick={(iso) => {
                setUntil(iso);
                setChoice("picked");
              }}
            />
          </fieldset>
          {until ? (
            <p data-testid="snooze-until" aria-live="polite" className="text-sm text-fg-muted">
              {untilText(until, zone)}
            </p>
          ) : null}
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

/** "Pick a time": a calendar and a time field in a popover; Set fills the end time. */
function TimePicker({
  pressed,
  zone,
  nowMs,
  onPick,
}: {
  pressed: boolean;
  zone: string;
  nowMs: number;
  onPick: (iso: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<Date | undefined>();
  const [time, setTime] = useState("09:00");
  const [problem, setProblem] = useState<string | null>(null);

  function set() {
    if (!day) return setProblem("Choose a day.");
    const iso = pickedUntil(day, time, zone);
    if (!iso) return setProblem("Choose a time.");
    setProblem(null);
    onPick(iso);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant={pressed ? "default" : "outline"}>
          Pick a time
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Pick a time" className="grid gap-3">
        <Calendar
          mode="single"
          selected={day}
          onSelect={setDay}
          disabled={{ before: todayIn(nowMs, zone) }}
          defaultMonth={day ?? todayIn(nowMs, zone)}
        />
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-time`}>Time</Label>
          <Input
            id={`${id}-time`}
            type="time"
            className="w-32"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
          <p className="text-xs text-fg-muted">In the deployment time zone ({zone}).</p>
        </div>
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
        <Button type="button" size="sm" onClick={set}>
          Set
        </Button>
      </PopoverContent>
    </Popover>
  );
}
