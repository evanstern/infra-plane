// The incident page (spec 066 D7, SPEC 9.2; spec 165): a brief on top (title, state, one sentence,
// what it touches, since when, the newest reading, and the buttons of the state); the plan that
// would fix it as the shared plan block; then four tabs, opening on What happened: the events with
// the notes as entries, Evidence with Members behind a link, Plans, and the Postmortem.
// Acknowledge, resolve and reopen are record writes by the operator; every change comes back as
// the new version of the incident, which the page shows.
import type { IncidentView, PostmortemView } from "@infra-plane/contracts";
import { SectionTabs } from "@infra-plane/ui/components/ds/section-tabs";
import { TimelineRow } from "@infra-plane/ui/components/ds/timeline-row";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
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
import { useEffect, useId, useMemo, useState } from "react";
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
import { incidentBrief, planWaits, vmIdsOf, whatHappened } from "~/lib/incidents";
import { IncidentBriefHeader } from "./incident-brief";
import { IncidentPlanBlock } from "./incident-plan-block";
import { PostmortemEditor } from "./postmortem-editor";
import { useLinkedPlans } from "./use-linked-plans";

/** A plan's state in words, for its row on the Plans tab. */
const PLAN_STATE_WORDS: Record<string, string> = {
  pending: "Waits for approval",
  approved: "Approved, not run",
  applying: "Running",
  applied: "Applied",
  rejected: "Rejected",
  expired: "Lapsed",
  invalid: "No longer valid",
};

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
  const [tab, setTab] = useState("what-happened");
  const [membersOpen, setMembersOpen] = useState(false);
  const linked = useLinkedPlans(view.plans.map((p) => p.planId));

  useEffect(() => {
    setView(initial);
    setDraft(initialPostmortem);
  }, [initial, initialPostmortem]);

  const active = view.status !== "resolved";
  const vmIds = vmIdsOf(view.entities);

  // The plans this page has read: which wait for the operator, newest link first.
  const planStates = view.plans.flatMap((p) => {
    const d = linked.details[p.planId];
    return d ? [{ planId: p.planId, status: d.status }] : [];
  });
  const waiting = [...view.plans]
    .sort((a, b) => (a.linkedAt < b.linkedAt ? 1 : a.linkedAt > b.linkedAt ? -1 : 0))
    .flatMap((p) => {
      const d = linked.details[p.planId];
      return d && planWaits(d.status) ? [d] : [];
    });
  const pendingCount = planStates.filter((p) => p.status === "pending").length;
  const brief = incidentBrief(view, planStates, nowMs);
  const entries = useMemo(() => whatHappened(view.events, view.notes), [view.events, view.notes]);

  function showTab(id: string) {
    setTab(id);
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}#${id}`,
    );
  }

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

  const waitingPlan = waiting[0];
  const moreWaiting = waiting.length - 1;

  const whatHappenedTab = (
    <div className="grid gap-4">
      <section aria-label="Incident timeline" className="grid gap-2">
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
        ) : (
          <ol className="m-0 list-none border-t border-border p-0">
            {entries.map((event) => (
              <TimelineRow key={event.id} event={event} showEntity={false} />
            ))}
          </ol>
        )}
      </section>
      {active ? (
        <form aria-label="Add a note" noValidate onSubmit={addNote} className="grid max-w-xl gap-2">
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
    </div>
  );

  const evidenceTab = (
    <div className="grid gap-3">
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
      <div>
        <Button
          type="button"
          variant="link"
          className="h-auto p-0"
          onClick={() => setMembersOpen(true)}
        >
          Change what belongs to this incident
        </Button>
      </div>
    </div>
  );

  const membersDialog = (
    <Dialog open={membersOpen} onOpenChange={setMembersOpen}>
      <DialogContent
        title="What belongs to this incident"
        description="The alert groups, Inbox items and events grouped under this incident"
        className="top-[12vh] max-w-xl"
      >
        <div className="grid gap-3 overflow-y-auto p-4">
          <h2 className="text-lg font-semibold">What belongs to this incident</h2>
          {error ? <Alert>{error}</Alert> : null}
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
          <div>
            <Button type="button" variant="outline" onClick={() => setMembersOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );

  const plansTab = (
    <div className="grid gap-3">
      {view.plans.length === 0 ? (
        <p className="text-sm text-muted-foreground">No plan is linked to this incident.</p>
      ) : (
        <ul aria-label="Plans" className="grid gap-1 text-sm">
          {view.plans.map((p) => {
            const d = linked.details[p.planId];
            const title = d?.brief?.title ?? p.planId;
            return (
              <li key={p.planId} className="flex flex-wrap items-center gap-x-3">
                <Link
                  to={planPath(p.planId)}
                  className="text-fg-accent underline-offset-2 hover:underline"
                >
                  {title}
                </Link>
                <span className="text-fg-muted">
                  {d
                    ? (PLAN_STATE_WORDS[d.status] ?? d.status)
                    : linked.failed.has(p.planId)
                      ? "Could not be read"
                      : "Reading the plan..."}
                </span>
                <span className="text-fg-muted">linked {formatTime(p.linkedAt)}</span>
              </li>
            );
          })}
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
            A plan runs nothing until an operator approves it.
          </p>
        </div>
      ) : null}
    </div>
  );

  const postmortemTab = (
    <Section title="Postmortem" label="Postmortem">
      {draft ? (
        <PostmortemEditor incidentId={view.id} draft={draft} csrf={csrf} onChange={onDraftChange} />
      ) : drafting === "late" ? (
        <p className="text-sm text-fg-muted">
          The draft is taking longer than expected. Reload the page to look again.
        </p>
      ) : drafting ? (
        <p role="status" className="text-sm text-fg-muted">
          Drafting the postmortem from this incident's timeline, evidence and notes...
        </p>
      ) : (
        <p className="text-sm text-fg-muted">Write the postmortem once the incident is resolved.</p>
      )}
    </Section>
  );

  return (
    <article aria-label={view.title} className="grid max-w-[1000px] gap-6 pb-10">
      <IncidentBriefHeader view={view} brief={brief}>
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
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void act(() => reopenIncident(view.id, view.version, csrf))}
            >
              Reopen
            </Button>
            {view.postmortem ? null : (
              <Button type="button" variant="outline" onClick={() => showTab("postmortem")}>
                Write postmortem
              </Button>
            )}
          </>
        )}
      </IncidentBriefHeader>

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

      {waitingPlan ? (
        <section aria-label="The plan that would fix it" className="grid max-w-xl gap-2">
          <IncidentPlanBlock
            detail={waitingPlan}
            csrf={csrf}
            nowMs={nowMs}
            reload={linked.reload}
          />
          {moreWaiting > 0 ? (
            <p className="m-0 text-sm text-fg-muted">
              {moreWaiting} more {moreWaiting === 1 ? "plan waits" : "plans wait"} {"\u2014"}{" "}
              <Button
                type="button"
                variant="link"
                className="h-auto p-0 align-baseline"
                onClick={() => showTab("plans")}
              >
                see Plans
              </Button>
            </p>
          ) : null}
        </section>
      ) : null}

      <SectionTabs
        label="Incident sections"
        hashSync
        value={tab}
        onValueChange={setTab}
        tabs={[
          { id: "what-happened", label: "What happened", content: whatHappenedTab },
          { id: "evidence", label: "Evidence", content: evidenceTab },
          {
            id: "plans",
            label: "Plans",
            count: pendingCount,
            countLabel: `${pendingCount} waiting for approval`,
            content: plansTab,
          },
          { id: "postmortem", label: "Postmortem", content: postmortemTab },
        ]}
      />
      {membersDialog}
    </article>
  );
}
