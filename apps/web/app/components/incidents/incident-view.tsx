// The incident page (spec 066 D7, SPEC 9.2): header with the Incident pill, title, severity and
// entities; the evidence; the events as one Timeline group; notes; plans opened from it; the
// resolution; and the postmortem draft. Acknowledge, resolve and reopen are record writes by the
// operator; every change comes back as the new version of the incident, which the page shows.
import type { IncidentView, PostmortemView } from "@infra-plane/contracts";
import { ActorTag, toActorTag } from "@infra-plane/ui/components/ds/actor-tag";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { entityPath, TimelineRow } from "@infra-plane/ui/components/ds/timeline-row";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useId, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ApiError,
  acknowledgeIncident,
  addIncidentNote,
  createRebootPlan,
  getIncident,
  getPostmortem,
  linkIncidentPlan,
  planPath,
  reopenIncident,
  resolveIncident,
  setIncidentMembers,
} from "~/lib/api";
import { vmIdsOf } from "~/lib/incidents";
import { PostmortemEditor } from "./postmortem-editor";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/** How often, and how many times, the page asks for a draft that is still being written. */
const DRAFT_POLL_MS = 1500;
const DRAFT_POLL_MAX = 40;

function Section({
  title,
  children,
  label,
}: {
  title: string;
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <section aria-label={label ?? title} className="grid gap-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

export function IncidentPage({
  initial,
  initialPostmortem,
  csrf,
  nowMs,
}: {
  initial: IncidentView;
  initialPostmortem: PostmortemView | null;
  csrf: string | null;
  nowMs: number;
}) {
  const uid = useId();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState(initialPostmortem);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<"acknowledge" | "resolve" | null>(
    params.get("acknowledge") === "1" && initial.status === "open" ? "acknowledge" : null,
  );
  const [ackNote, setAckNote] = useState("");
  const [resolution, setResolution] = useState("");
  const [noteText, setNoteText] = useState("");
  const [planId, setPlanId] = useState("");
  const [drafting, setDrafting] = useState<"waiting" | "late" | null>(null);

  useEffect(() => {
    setView(initial);
    setDraft(initialPostmortem);
  }, [initial, initialPostmortem]);

  const active = view.status !== "resolved";
  const vmIds = vmIdsOf(view.entities);

  // A resolved incident's draft is written in the background: ask for it until it is there.
  const wantsDraft = (view.status === "resolved" || view.hasDraft) && draft === null;
  useEffect(() => {
    if (!wantsDraft) {
      setDrafting(null);
      return;
    }
    let cancelled = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setDrafting("waiting");
    const poll = async () => {
      tries += 1;
      try {
        const found = await getPostmortem(view.id);
        if (cancelled) return;
        if (found) {
          setDraft(found);
          return;
        }
      } catch {
        if (cancelled) return;
      }
      if (tries >= DRAFT_POLL_MAX) setDrafting("late");
      else timer = setTimeout(() => void poll(), DRAFT_POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [wantsDraft, view.id]);

  /** Runs one write. A stale version reloads the incident, so the next try is on the new one. */
  async function act(work: () => Promise<IncidentView>, after?: () => void) {
    setBusy(true);
    setError(null);
    try {
      setView(await work());
      after?.();
    } catch (e) {
      setError(messageOf(e));
      if (e instanceof ApiError && e.code === "incident.conflict") {
        await getIncident(view.id).then(setView, () => undefined);
      }
    } finally {
      setBusy(false);
    }
  }

  const acknowledge = (event: React.FormEvent) => {
    event.preventDefault();
    const note = ackNote.trim();
    void act(
      () =>
        acknowledgeIncident(
          view.id,
          { ...(note ? { note } : {}), expectedVersion: view.version },
          csrf,
        ),
      () => {
        setForm(null);
        setAckNote("");
      },
    );
  };

  const resolve = (event: React.FormEvent) => {
    event.preventDefault();
    const text = resolution.trim();
    if (text === "") {
      setError("Write how it was resolved.");
      return;
    }
    void act(
      () => resolveIncident(view.id, text, view.version, csrf),
      () => {
        setForm(null);
        setResolution("");
      },
    );
  };

  const addNote = (event: React.FormEvent) => {
    event.preventDefault();
    const text = noteText.trim();
    if (text === "") {
      setError("Write the note first.");
      return;
    }
    void act(
      () => addIncidentNote(view.id, text, view.version, csrf),
      () => setNoteText(""),
    );
  };

  const linkPlan = (event: React.FormEvent) => {
    event.preventDefault();
    const id = planId.trim();
    if (id === "") {
      setError("Give the id of the plan to link.");
      return;
    }
    void act(
      () => linkIncidentPlan(view.id, id, view.version, csrf),
      () => setPlanId(""),
    );
  };

  /** Plans a reboot, links it to the incident, and lands on it; the plan page links back. */
  async function openRebootPlan(vmid: number) {
    setBusy(true);
    setError(null);
    try {
      const plan = await createRebootPlan(vmid, csrf);
      await linkIncidentPlan(view.id, plan.id, view.version, csrf);
      await navigate(`${planPath(plan.id)}?incident=${encodeURIComponent(view.id)}`);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  // The postmortem changed (saved, filed or unfiled): the incident's own record moved with it.
  function onDraftChange(next: PostmortemView) {
    setDraft(next);
    void getIncident(view.id).then(setView, () => undefined);
  }

  return (
    <article aria-label={view.title} className="grid max-w-[1000px] gap-6 pb-10">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{view.title}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <StatusBadge family="Incident" state={view.status} />
          <span>
            Severity <span className="font-medium">{view.severity}</span>
          </span>
          {view.entities.map((e) => {
            const href = entityPath(e);
            return href ? (
              <Link
                key={e}
                to={href}
                className="mono text-fg-accent underline-offset-2 hover:underline"
              >
                {e}
              </Link>
            ) : (
              <span key={e} className="mono text-fg-muted">
                {e}
              </span>
            );
          })}
        </div>
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
          <span>Declared {formatTime(view.declaredAt)} by</span>
          <ActorTag {...toActorTag(view.declaredBy)} />
          {view.acknowledgedAt && view.acknowledgedBy ? (
            <>
              <span>, acknowledged {formatTime(view.acknowledgedAt)} by</span>
              <ActorTag {...toActorTag(view.acknowledgedBy)} />
            </>
          ) : null}
        </p>
        <div className="flex flex-wrap gap-2">
          {view.status === "open" ? (
            <Button type="button" disabled={busy} onClick={() => setForm("acknowledge")}>
              Acknowledge
            </Button>
          ) : null}
          {active ? (
            <Button
              type="button"
              variant={view.status === "open" ? "outline" : "default"}
              disabled={busy}
              onClick={() => setForm("resolve")}
            >
              Resolve
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void act(() => reopenIncident(view.id, view.version, csrf))}
            >
              Reopen
            </Button>
          )}
        </div>
      </header>

      {form === "acknowledge" ? (
        <form
          aria-label="Acknowledge"
          noValidate
          onSubmit={acknowledge}
          className="grid max-w-xl gap-3 rounded-md border bg-card p-3"
        >
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-ack`}>Note (optional)</Label>
            <Textarea
              id={`${uid}-ack`}
              rows={2}
              value={ackNote}
              onChange={(e) => setAckNote(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Acknowledge incident
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setForm(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {form === "resolve" ? (
        <form
          aria-label="Resolve"
          noValidate
          onSubmit={resolve}
          className="grid max-w-xl gap-3 rounded-md border bg-card p-3"
        >
          <p className="text-sm text-fg-muted">
            Resolving starts a postmortem draft from this incident's events, evidence and notes.
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-res`}>Resolution</Label>
            <Textarea
              id={`${uid}-res`}
              rows={3}
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Resolve incident
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setForm(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {error ? <Alert>{error}</Alert> : null}

      {view.resolution ? (
        <Section title="Resolution">
          <p className="text-sm whitespace-pre-wrap">{view.resolution.text}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
            <span>Resolved {formatTime(view.resolution.at)} by</span>
            <ActorTag {...toActorTag(view.resolution.by)} />
          </p>
        </Section>
      ) : null}

      <Section title="Evidence">
        {view.evidence.length === 0 ? (
          <p className="text-sm text-muted-foreground">No evidence is attached to the members.</p>
        ) : (
          <Table aria-label="Evidence">
            <TableHeader>
              <TableRow>
                <TableHead>Fact</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Age</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.evidence.map((row) => (
                <TableRow key={`${row.source}:${row.fact}`}>
                  <TableCell className="whitespace-normal">{row.fact}</TableCell>
                  <TableCell className="mono text-xs whitespace-normal text-fg-muted">
                    {row.source}
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {formatAgo(row.at, nowMs)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <h3 className="text-sm font-semibold">Members</h3>
        <ul aria-label="Members" className="grid gap-1 text-sm">
          {view.members.map((m) => (
            <li key={`${m.kind}:${m.id}`} className="flex flex-wrap items-center gap-x-3">
              <span className="text-fg-muted">{m.kind}</span>
              {m.link ? (
                <Link to={m.link} className="text-fg-accent underline-offset-2 hover:underline">
                  {m.label ?? m.id}
                </Link>
              ) : (
                <span>{m.label ?? m.id}</span>
              )}
              {m.auto ? <span className="text-fg-muted">joined by itself</span> : null}
              {active ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={`Remove member ${m.label ?? m.id}`}
                  onClick={() =>
                    void act(() =>
                      setIncidentMembers(
                        view.id,
                        { remove: [{ kind: m.kind, id: m.id }] },
                        view.version,
                        csrf,
                      ),
                    )
                  }
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Timeline" label="Incident timeline">
        {view.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
        ) : (
          <ol className="m-0 list-none border-t border-border p-0">
            {view.events.map((event) => (
              <TimelineRow key={event.id} event={event} showEntity={false} />
            ))}
          </ol>
        )}
      </Section>

      <Section title="Notes">
        {view.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        ) : (
          <ul aria-label="Notes" className="grid gap-2">
            {view.notes.map((n) => (
              <li key={n.id} className="grid gap-0.5 text-sm">
                <span className="flex flex-wrap items-center gap-x-2 text-fg-muted">
                  <ActorTag {...toActorTag(n.by)} />
                  <time dateTime={n.at}>{formatTime(n.at)}</time>
                </span>
                <span className="whitespace-pre-wrap">{n.text}</span>
              </li>
            ))}
          </ul>
        )}
        {active ? (
          <form
            aria-label="Add a note"
            noValidate
            onSubmit={addNote}
            className="grid max-w-xl gap-2"
          >
            <Label htmlFor={`${uid}-note`}>Add a note</Label>
            <Textarea
              id={`${uid}-note`}
              rows={2}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
            <div>
              <Button type="submit" variant="outline" disabled={busy}>
                Add note
              </Button>
            </div>
          </form>
        ) : null}
      </Section>

      <Section title="Plans">
        {view.plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">No plan is linked to this incident.</p>
        ) : (
          <ul aria-label="Plans" className="grid gap-1 text-sm">
            {view.plans.map((p) => (
              <li key={p.planId} className="flex flex-wrap items-center gap-x-3">
                <Link
                  to={planPath(p.planId)}
                  className="mono text-fg-accent underline-offset-2 hover:underline"
                >
                  {p.planId}
                </Link>
                <span className="text-fg-muted">linked {formatTime(p.linkedAt)}</span>
              </li>
            ))}
          </ul>
        )}
        {active ? (
          <div className="grid gap-3">
            {vmIds.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {vmIds.map((vmid) => (
                  <Button
                    key={vmid}
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void openRebootPlan(vmid)}
                  >
                    Open a reboot plan for vm:{vmid}
                  </Button>
                ))}
              </div>
            ) : null}
            <form
              aria-label="Link a plan"
              noValidate
              onSubmit={linkPlan}
              className="flex flex-wrap items-end gap-2"
            >
              <div className="grid gap-1.5">
                <Label htmlFor={`${uid}-plan`}>Link an existing plan</Label>
                <Input
                  id={`${uid}-plan`}
                  className="mono w-72"
                  placeholder="plan id"
                  value={planId}
                  onChange={(e) => setPlanId(e.target.value)}
                />
              </div>
              <Button type="submit" variant="outline" disabled={busy}>
                Link plan
              </Button>
            </form>
            <p className="text-sm text-fg-muted">
              A plan runs nothing until an operator approves it on its own page.
            </p>
          </div>
        ) : null}
      </Section>

      {draft || drafting ? (
        <Section title="Postmortem" label="Postmortem">
          {draft ? (
            <PostmortemEditor
              incidentId={view.id}
              draft={draft}
              csrf={csrf}
              onChange={onDraftChange}
            />
          ) : drafting === "late" ? (
            <p className="text-sm text-fg-muted">
              The draft is taking longer than expected. Reload the page to look again.
            </p>
          ) : (
            <p role="status" className="text-sm text-fg-muted">
              Drafting the postmortem from this incident's timeline, evidence and notes...
            </p>
          )}
        </Section>
      ) : null}
    </article>
  );
}
