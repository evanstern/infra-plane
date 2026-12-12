// The evidence body of research.open (spec 072 D5): the question that got no sourced answer, the
// sources searched, why the answer abstained, and the way back to the conversation. The facts come
// from the item's own evidence rows, which the kind writes as `Asked:`, `Sources searched:` and
// `Abstained:`.
import { Link } from "react-router";
import type { InboxItem } from "~/lib/api";
import { ABSTAIN_TEXT } from "~/lib/qa-reason-text";

const factOf = (item: InboxItem, prefix: string): string | null => {
  const row = item.evidence.find((e) => e.fact.startsWith(prefix));
  return row ? row.fact.slice(prefix.length).trim() : null;
};

export function ResearchOpenBody({ item }: { item: InboxItem }) {
  const question = factOf(item, "Asked:") ?? item.title;
  const searched = factOf(item, "Sources searched:");
  const reason = factOf(item, "Abstained:");
  const reasonText = reason ? (ABSTAIN_TEXT[reason as keyof typeof ABSTAIN_TEXT] ?? reason) : null;
  const sources = searched ? searched.split(",").map((s) => s.trim()) : [];
  return (
    <section data-slot="research-open" className="space-y-2 text-sm">
      <div>
        <h3 className="font-semibold">Question</h3>
        <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{question}</p>
      </div>
      <div>
        <h3 className="font-semibold">Sources searched</h3>
        {sources.length > 0 ? (
          <ul aria-label="Sources searched" className="m-0 list-disc pl-5">
            {sources.map((s) => (
              <li key={s} className="mono">
                {s}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-muted-foreground">No source was searched.</p>
        )}
      </div>
      {reasonText ? (
        <div>
          <h3 className="font-semibold">Why there was no answer</h3>
          <p className="m-0">{reasonText}</p>
        </div>
      ) : null}
      {item.entity?.href ? (
        <p className="m-0">
          <Link to={item.entity.href} className="underline underline-offset-2">
            Open the conversation
          </Link>
        </p>
      ) : null}
    </section>
  );
}
