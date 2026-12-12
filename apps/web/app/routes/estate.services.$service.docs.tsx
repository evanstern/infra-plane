import type { FactDisagreement } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { useOutletContext } from "react-router";
import { EntityRunbooks } from "~/components/runbooks/entity-runbooks";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { serviceTabView } from "~/lib/views";

export const handle = { view: serviceTabView("docs") };

// The Docs tab (spec 046 US2): the catalog's references. The coverage service decides whether any
// resolves (the context engine's answer); when none does, each is listed as not found.
export function meta() {
  return [{ title: "Service docs - infra-plane" }];
}

export default function ServiceDocsTab() {
  const { entry, row, disagreements } = useOutletContext<ServiceLayoutData>();
  if (!entry) return null;
  const documented = row?.cells.find((c) => c.column === "documented");
  const missing = documented?.state === "gap" && entry.docs.length > 0;
  return (
    <div className="space-y-3">
      {documented?.reason ? (
        <p className="text-sm text-muted-foreground">{documented.reason}</p>
      ) : null}
      {entry.docs.length > 0 ? (
        <ul aria-label="Document references" className="divide-y rounded-md border">
          {entry.docs.map((d) => (
            <li
              key={`${d.title}:${d.ref}`}
              className="flex flex-wrap items-center gap-3 p-3 text-sm"
            >
              {/^https?:\/\//.test(d.ref) ? (
                <a
                  href={d.ref}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-[var(--fg-accent)] underline-offset-2 hover:underline"
                >
                  {d.title}
                </a>
              ) : (
                <span>{d.title}</span>
              )}
              <span className="mono text-muted-foreground">{d.ref}</span>
              {missing ? (
                <>
                  <StatusBadge family="Coverage" state="gap" />
                  <span>not found</span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {disagreements.length > 0 ? <Disagreements items={disagreements} /> : null}
      <EntityRunbooks entity={`service:${entry.name}`} />
    </div>
  );
}

const FACT_LABEL: Record<FactDisagreement["fact"], string> = {
  placement: "Placement",
  image: "Image",
};

// Catalog facts that live state contradicts (spec 056 US4): what the catalog or the declaration
// says, and what is running.
function Disagreements({ items }: { items: readonly FactDisagreement[] }) {
  return (
    <section aria-label="Disagrees with live state" className="space-y-2">
      <h2 className="text-lg font-semibold">Disagrees with live state</h2>
      <ul className="divide-y rounded-md border">
        {items.map((d) => (
          <li
            key={`${d.fact}:${d.stated}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm"
          >
            <span className="font-semibold">{FACT_LABEL[d.fact]}</span>
            <span>
              says <span className="mono">{d.stated}</span>
            </span>
            <span>
              live: <span className="mono">{d.live}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
