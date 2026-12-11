import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useId, useState } from "react";
import type { ScheduleCreateRequest, ScheduleJobKind } from "~/lib/api";
import {
  type CadenceKind,
  DAY_LABELS,
  type FieldErrors,
  SCHEDULE_INTERVAL_UNITS,
  SCHEDULE_WEEKDAYS,
  type ScheduleFormValues,
  UNIT_LABELS,
  validateForm,
} from "~/lib/schedules";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-2";

/**
 * The New schedule and Edit schedule form (spec 047 D10): a title, the job kind, and a cadence of
 * every N unit, daily at a time, or weekly on a day at a time. It checks what the API checks
 * (title, the 5-minute floor, the time), then hands the request to `onSubmit`; a message the API
 * answers with comes back through `serverErrors` and lands next to its field.
 */
export function ScheduleForm({
  label,
  submitLabel,
  initial,
  jobKinds,
  busy,
  serverErrors,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  initial: ScheduleFormValues;
  jobKinds: readonly ScheduleJobKind[];
  busy: boolean;
  serverErrors: FieldErrors;
  onSubmit: (body: ScheduleCreateRequest) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [v, setV] = useState(initial);
  const [local, setLocal] = useState<FieldErrors>({});
  const errors = { ...serverErrors, ...local };
  const set = <K extends keyof ScheduleFormValues>(k: K, value: ScheduleFormValues[K]) => {
    setV((prev) => ({ ...prev, [k]: value }));
    setLocal({});
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = validateForm(v);
    if (!result.ok) {
      setLocal(result.errors);
      return;
    }
    setLocal({});
    onSubmit(result.body);
  }

  const field = (name: keyof FieldErrors) => ({
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
  });
  const message = (name: keyof FieldErrors) =>
    errors[name] ? (
      <p id={`${id}-${name}-error`} className="text-xs text-destructive">
        {errors[name]}
      </p>
    ) : null;

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={label}
      className="grid max-w-xl gap-4 rounded-md border bg-bg-sunken p-4"
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-title`}>Title</Label>
        <Input
          id={`${id}-title`}
          maxLength={120}
          value={v.title}
          onChange={(e) => set("title", e.target.value)}
          {...field("title")}
        />
        {message("title")}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-job`}>Job</Label>
        <select
          id={`${id}-job`}
          className={selectClass}
          value={v.jobKind}
          onChange={(e) => set("jobKind", e.target.value)}
          {...field("jobKind")}
        >
          {jobKinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.title}
            </option>
          ))}
        </select>
        {message("jobKind")}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-kind`}>Repeats</Label>
        <select
          id={`${id}-kind`}
          className={selectClass}
          value={v.cadenceKind}
          onChange={(e) => set("cadenceKind", e.target.value as CadenceKind)}
        >
          <option value="every">Every N minutes, hours or days</option>
          <option value="daily">Daily at a time</option>
          <option value="weekly">Weekly on a day</option>
        </select>
      </div>
      {v.cadenceKind === "every" ? (
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-n`}>Every</Label>
            <Input
              id={`${id}-n`}
              inputMode="numeric"
              value={v.n}
              onChange={(e) => set("n", e.target.value)}
              {...field("n")}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-unit`}>Unit</Label>
            <select
              id={`${id}-unit`}
              className={selectClass}
              value={v.unit}
              onChange={(e) => set("unit", e.target.value as ScheduleFormValues["unit"])}
            >
              {SCHEDULE_INTERVAL_UNITS.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABELS[u]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">{message("n")}</div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {v.cadenceKind === "weekly" ? (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-day`}>Day</Label>
              <select
                id={`${id}-day`}
                className={selectClass}
                value={v.day}
                onChange={(e) => set("day", e.target.value as ScheduleFormValues["day"])}
                {...field("day")}
              >
                {SCHEDULE_WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {DAY_LABELS[d]}
                  </option>
                ))}
              </select>
              {message("day")}
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-at`}>At</Label>
            <Input
              id={`${id}-at`}
              type="time"
              value={v.at}
              onChange={(e) => set("at", e.target.value)}
              {...field("at")}
            />
            {message("at")}
          </div>
          <p className="col-span-2 text-xs text-fg-muted">
            Times are in the deployment's time zone.
          </p>
        </div>
      )}
      {errors.form ? (
        <p role="alert" className="text-sm text-destructive">
          {errors.form}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
