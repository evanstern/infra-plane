// One note in full: body, tags and provenance (spec 179 D3). The provenance names who proposed it,
// the conversation, the audit rows it cites, whether the turn was tainted and the guard's reasons.
import type { MemoryNote } from "@infra-plane/contracts";
import { Link } from "react-router";
import { auditHref, conversationHref, dayOf, proposerText } from "~/lib/memory";

export function NoteDetail({ note }: { note: MemoryNote }) {
  const p = note.provenance;
  const reasons = p.verdicts.flatMap((v) => v.reasons.map((r) => `${v.decision}: ${r.code}`));
  return (
    <div data-slot="memory-detail" className="space-y-2 text-sm">
      <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p>
      {note.tags.length > 0 ? (
        <ul aria-label="Tags" className="m-0 flex list-none flex-wrap gap-2 p-0">
          {note.tags.map((t) => (
            <li key={t} className="mono text-xs text-muted-foreground">
              #{t}
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="m-0 space-y-1 text-xs text-muted-foreground">
        <div>
          <dt className="inline font-semibold">Proposed by </dt>
          <dd className="inline m-0">{proposerText(note)}</dd>
        </div>
        {p.conversationId ? (
          <div>
            <dt className="inline font-semibold">Conversation </dt>
            <dd className="inline m-0">
              <Link
                to={conversationHref(p.conversationId)}
                className="text-fg-accent underline-offset-2 hover:underline"
              >
                Open the conversation
              </Link>
            </dd>
          </div>
        ) : null}
        {p.auditSeqs.length > 0 ? (
          <div>
            <dt className="inline font-semibold">Audit rows </dt>
            <dd className="inline m-0">
              {p.auditSeqs.map((a) => (
                <Link
                  key={a.seq}
                  to={auditHref(a.seq)}
                  className="mono mr-2 text-fg-accent underline-offset-2 hover:underline"
                >
                  #{a.seq}
                </Link>
              ))}
            </dd>
          </div>
        ) : null}
        {p.tainted ? <div>The turn that proposed this note was tainted.</div> : null}
        {reasons.length > 0 ? (
          <ul aria-label="Guard reasons" className="m-0 list-disc pl-4">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : null}
        <div>
          Expires {dayOf(note.expiresAt)}
          {note.acceptedBy ? `; accepted by ${note.acceptedBy}` : ""}
        </div>
      </dl>
    </div>
  );
}
