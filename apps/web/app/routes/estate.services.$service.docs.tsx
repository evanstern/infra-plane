import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { useOutletContext } from "react-router";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { serviceTabView } from "~/lib/views";

export const handle = { view: serviceTabView("docs") };

// The Docs tab (spec 046 US2): the catalog's references. The coverage service decides whether any
// resolves (the context engine's answer); when none does, each is listed as not found.
export function meta() {
  return [{ title: "Service docs - infra-plane" }];
}

export default function ServiceDocsTab() {
  const { entry, row } = useOutletContext<ServiceLayoutData>();
  if (!entry) return null;
  const documented = row?.cells.find((c) => c.column === "documented");
  const missing = documented?.state === "gap" && entry.docs.length > 0;
  return (
    <div className="space-y-3">
      {documented?.reason ? (
        <p className="text-sm text-muted-foreground">{documented.reason}</p>
      ) : null}
      <ul aria-label="Document references" className="divide-y rounded-md border">
        {entry.docs.map((d) => (
          <li key={`${d.title}:${d.ref}`} className="flex flex-wrap items-center gap-3 p-3 text-sm">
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
    </div>
  );
}
