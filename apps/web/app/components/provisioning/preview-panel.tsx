// The preview of a new VM (spec 076): the plan summary first (counts and the address table, with
// anything that changes outside the new file marked in amber), then the file that would be added
// and the cloud-init preview. The cloud-init preview is read only and shows a secret only as the
// reference the template wrote. Nothing here is written anywhere.
import { describeIacCounts, type IacPlanChange, type VmPreview } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";

/** The plan's changes as a table; a change outside the new file is flagged with the amber marker. */
export function PlanTable({
  changes,
  outside,
}: {
  changes: readonly IacPlanChange[];
  outside: readonly IacPlanChange[];
}) {
  if (changes.length === 0) {
    return <p className="text-sm text-muted-foreground">The plan changes no resource.</p>;
  }
  const flagged = new Set(outside.map((c) => `${c.action}\u0000${c.addr}`));
  return (
    <div className="relative overflow-x-auto rounded-md border border-border">
      <table data-slot="plan-table" className="w-full border-collapse text-left text-sm">
        <thead className="bg-bg-sunken text-fg-muted">
          <tr>
            <th scope="col" className="px-2 py-1 font-medium">
              Action
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              Resource
            </th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => {
            const out = flagged.has(`${c.action}\u0000${c.addr}`);
            return (
              <tr
                key={`${c.action}\u0000${c.addr}`}
                data-op={c.action}
                data-outside={out ? "true" : undefined}
                className="border-t border-border"
              >
                <td className="space-x-1 px-2 py-1">
                  <span>{c.action}</span>
                  {out ? <StatusBadge family="Marker" state="destructive" /> : null}
                </td>
                <td className="mono px-2 py-1 break-all">{c.addr}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FileBlock({
  title,
  path,
  note,
  content,
  slot,
}: {
  title: string;
  path: string;
  note?: string;
  content: string;
  slot: string;
}) {
  return (
    <section data-slot={slot} className="space-y-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mono text-xs text-muted-foreground">{path}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      <pre className="mono m-0 max-h-96 overflow-auto rounded-md bg-bg-sunken p-2 text-xs whitespace-pre-wrap break-all">
        {content}
      </pre>
    </section>
  );
}

export function PreviewPanel({ preview }: { preview: VmPreview }) {
  const spec = preview.speculative;
  return (
    <div data-slot="vm-preview" className="space-y-4">
      <section aria-label="Plan" className="space-y-2">
        <h3 className="text-sm font-semibold">Plan for {preview.name}</h3>
        {spec.state === "failed" ? (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            The speculative plan failed ({spec.errorWord}). Fix that before opening a pull request;
            the tool's own output is on the server, not here.
          </p>
        ) : (
          <>
            <p data-slot="plan-counts" className="text-sm">
              {describeIacCounts(spec.summary.counts)}
            </p>
            <PlanTable changes={spec.summary.changes} outside={preview.outside} />
            {preview.outside.length > 0 ? (
              <div
                role="status"
                data-slot="outside-changes"
                className="space-y-1 rounded-md border border-border p-3 text-sm"
              >
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <StatusBadge family="Marker" state="destructive" />
                  This plan also changes {preview.outside.length} resource
                  {preview.outside.length === 1 ? "" : "s"} outside the new file.
                </p>
                <ul className="mono text-xs">
                  {preview.outside.map((c) => (
                    <li key={`${c.action}\u0000${c.addr}`}>
                      {c.action} {c.addr}
                    </li>
                  ))}
                </ul>
                <p>Opening the pull request needs a reason, typed on the confirm card.</p>
              </div>
            ) : null}
          </>
        )}
      </section>
      <FileBlock
        slot="rendered-file"
        title="File that would be added"
        path={preview.file.path}
        content={preview.file.content}
      />
      {preview.cloudInit ? (
        <FileBlock
          slot="cloud-init"
          title="Cloud-init preview (read only)"
          path={preview.cloudInit.path}
          note="Secrets appear only as references; infra-plane never fills a value in."
          content={preview.cloudInit.content}
        />
      ) : null}
    </div>
  );
}
