import { Button } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  createSchedule,
  deleteSchedule,
  getSchedules,
  pauseSchedule,
  resumeSchedule,
  runScheduleNow,
  type ScheduleCreateRequest,
  type ScheduleList,
  updateSchedule,
} from "~/lib/api";
import { WEEKLY_DIGEST_JOB, WEEKLY_DIGEST_SUGGESTION } from "~/lib/reports";
import { emptyForm, type FieldErrors, fieldErrorsFromApi, formFromSchedule } from "~/lib/schedules";
import { DeleteDialog } from "./delete-dialog";
import { ScheduleForm } from "./schedule-form";
import { type RowAction, ScheduleRow } from "./schedule-row";

const POLL_MS = 2000;

/**
 * The Schedules section of the Automation page (spec 047 D10): the rows, the New schedule form and
 * the row actions. Writes go through the API and the list reloads after each. While a run is
 * running the list reloads every 2 seconds, so its pill turns to the outcome.
 */
export function SchedulesSection({ initial }: { initial: ScheduleList }) {
  const csrf = useCsrf();
  const [list, setList] = useState(initial);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formErrors, setFormErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setList(initial), [initial]);

  // `/agents?new=schedule` opens the form (spec 100 D3), also when the link is followed again.
  const { search, key } = useLocation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` re-opens the form on a repeated link.
  useEffect(() => {
    if (new URLSearchParams(search).get("new") === "schedule") {
      setFormErrors({});
      setCreating(true);
    }
  }, [search, key]);

  const refresh = useCallback(async () => {
    setList(await getSchedules());
  }, []);

  const running = list.schedules.some(
    (s) => s.lastRun?.state === "running" || s.lastRun?.state === "pending",
  );
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refresh().catch(() => undefined), POLL_MS);
    return () => clearInterval(t);
  }, [running, refresh]);

  // An Inbox link opens the page at `#schedule-<id>`; the rows exist only after the load.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls once, when the rows first show.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (hash) document.getElementById(hash)?.scrollIntoView?.({ block: "center" });
  }, []);

  async function write(work: () => Promise<void>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setFormErrors({});
    setNotice(null);
    try {
      await work();
      await refresh();
      setNotice(success);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "bad-input") {
        setFormErrors(fieldErrorsFromApi(e.detail, e.message));
      }
      setError(e instanceof Error ? e.message : "Unexpected error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const jobTitle = (id: string) => list.jobKinds.find((k) => k.id === id)?.title ?? id;

  async function create(body: ScheduleCreateRequest) {
    const ok = await write(
      async () => void (await createSchedule(body, csrf)),
      "Schedule created.",
    );
    if (ok) setCreating(false);
  }

  // Offered, not created (spec 054 D4): only where the job kind exists and no schedule runs it.
  const suggestDigest =
    list.jobKinds.some((k) => k.id === WEEKLY_DIGEST_JOB) &&
    !list.schedules.some((s) => s.jobKind === WEEKLY_DIGEST_JOB);

  async function addDigest() {
    await write(
      async () =>
        void (await createSchedule(
          { ...WEEKLY_DIGEST_SUGGESTION, cadence: { ...WEEKLY_DIGEST_SUGGESTION.cadence } },
          csrf,
        )),
      "Schedule created.",
    );
  }

  async function edit(id: string, version: number, body: ScheduleCreateRequest) {
    const ok = await write(
      async () => void (await updateSchedule(id, { ...body, version }, csrf)),
      "Schedule saved.",
    );
    if (ok) setEditing(null);
  }

  async function act(id: string, action: RowAction) {
    if (action === "edit") {
      setFormErrors({});
      setEditing(editing === id ? null : id);
      return;
    }
    if (action === "delete") {
      setDeleting(id);
      return;
    }
    const work = {
      pause: async () => void (await pauseSchedule(id, csrf)),
      resume: async () => void (await resumeSchedule(id, csrf)),
      run: async () => {
        const run = await runScheduleNow(id, csrf);
        if (run.state === "skipped")
          throw new Error("Not started: the previous run is still running.");
      },
    }[action];
    const done = { pause: "Paused.", resume: "Resumed.", run: "Run started." }[action];
    await write(work, done);
  }

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const deletingSchedule = list.schedules.find((s) => s.id === deleting);

  return (
    <section aria-labelledby="schedules-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="schedules-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
          Schedules
        </h2>
        {creating ? null : (
          <Button
            type="button"
            onClick={() => {
              setFormErrors({});
              setCreating(true);
            }}
          >
            New schedule
          </Button>
        )}
      </div>

      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}
      {error && ((!creating && editing === null) || Object.keys(formErrors).length === 0) ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {creating ? (
        <ScheduleForm
          label="New schedule"
          submitLabel="Create schedule"
          initial={emptyForm(list.jobKinds[0]?.id ?? "")}
          jobKinds={list.jobKinds}
          busy={busy}
          serverErrors={formErrors}
          onSubmit={(body) => void create(body)}
          onCancel={() => setCreating(false)}
        />
      ) : null}

      {suggestDigest ? (
        <div
          data-slot="schedule-suggestion"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-bg-sunken px-4 py-3"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium">Weekly digest — Mondays 07:00</p>
            <p className="text-sm text-fg-muted">
              Suggested: writes a report of what changed, failed, drifted or is unverified.
            </p>
          </div>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void addDigest()}>
            Add
          </Button>
        </div>
      ) : null}

      {list.schedules.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No schedules yet. A schedule runs a job, such as checking every source, on a cadence.
        </p>
      ) : (
        <ul className="rounded-md border" aria-label="Schedules">
          {list.schedules.map((s) => (
            <ScheduleRow
              key={s.id}
              schedule={s}
              jobTitle={jobTitle(s.jobKind)}
              expanded={expanded.has(s.id)}
              busy={busy}
              onToggle={() => toggle(s.id)}
              onAction={(a) => void act(s.id, a)}
            >
              {editing === s.id ? (
                <ScheduleForm
                  label="Edit schedule"
                  submitLabel="Save changes"
                  initial={formFromSchedule(s)}
                  jobKinds={list.jobKinds}
                  busy={busy}
                  serverErrors={formErrors}
                  onSubmit={(body) => void edit(s.id, s.version, body)}
                  onCancel={() => setEditing(null)}
                />
              ) : null}
            </ScheduleRow>
          ))}
        </ul>
      )}

      <DeleteDialog
        title={deletingSchedule?.title ?? null}
        busy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const id = deleting;
          if (!id) return;
          void write(async () => deleteSchedule(id, csrf), "Schedule deleted.").then(() =>
            setDeleting(null),
          );
        }}
      />
    </section>
  );
}
