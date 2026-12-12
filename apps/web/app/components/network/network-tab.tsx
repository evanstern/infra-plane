// The Routes tab and the DNS records tab of a mapped service page (spec 074): per instance a line
// that says whether it was read, its rows (name, state, declared and live text), and Plan sync. A
// click plans the sync and opens the plan page with its diff; nothing is written until an operator
// approves and applies it. Rows hold declared and live route text or record values only.
import type { RecordRow, RouteRow } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useState } from "react";
import { useNavigate } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import { PlanMark } from "~/components/workload-actions";
import { ApiError, createNetworkPlan, isSignedOut, planPath, type SignedOut } from "~/lib/api";
import { type NetworkGroup, sourceProblem } from "~/lib/network";

type Row = RouteRow | RecordRow;

const needsSync = (r: Row): boolean =>
  r.state === "changed" || r.state === "missing" || r.state === "extra";

function SyncButton({
  action,
  instance,
  disabled,
}: {
  action: "route.sync" | "dns.sync";
  instance: string;
  disabled: boolean;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upToDate, setUpToDate] = useState(false);

  async function plan() {
    setBusy(true);
    setError(null);
    try {
      const created = await createNetworkPlan(action, instance, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      if (
        e instanceof ApiError &&
        (e.code === "routes.up_to_date" || e.code === "dns.up_to_date")
      ) {
        setUpToDate(true);
      } else {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
      setBusy(false);
    }
  }

  if (upToDate) {
    return (
      <span role="status" data-slot="network-up-to-date" className="text-sm text-fg-muted">
        Already in sync
      </span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || busy}
        aria-label={`Plan sync of ${instance}`}
        onClick={() => void plan()}
      >
        Plan sync
        <PlanMark />
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function Declared({ text, label }: { text: string | null; label: string }) {
  if (text === null) return <span className="text-muted-foreground">none</span>;
  if (!text.includes("\n")) return <span className="mono break-all">{text}</span>;
  return (
    <details>
      <summary className="cursor-pointer text-sm underline">{label}</summary>
      <pre className="m-0 mt-1 max-h-60 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {text}
      </pre>
    </details>
  );
}

export function NetworkTab({
  kind,
  groups,
}: {
  kind: "routes" | "records";
  groups: readonly NetworkGroup<Row>[];
}) {
  const noun = kind === "routes" ? "route" : "record";
  const action = kind === "routes" ? "route.sync" : "dns.sync";
  return (
    <section className="space-y-6" data-slot={`network-${kind}`}>
      <p className="text-sm text-muted-foreground">
        {kind === "routes"
          ? "Routes the repository declares against the route files the proxy serves now. Syncing writes only the files infra-plane owns."
          : "DNS records the repository declares against the records the server holds now. Syncing changes only records infra-plane manages; others are listed and never touched."}
      </p>
      {groups.map((g) => {
        const problem = sourceProblem(g.source);
        const changes = g.rows.filter(needsSync).length;
        return (
          <div key={g.source.instance} className="space-y-2" data-instance={g.source.instance}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">
                <span className="mono">{g.source.instance}</span>{" "}
                <span className="font-normal text-muted-foreground">
                  ({g.source.adapter}
                  {g.source.revision ? `, declared at ${g.source.revision.slice(0, 12)}` : ""})
                </span>
              </h2>
              <SyncButton
                action={action}
                instance={g.source.instance}
                disabled={!g.source.ok || changes === 0}
              />
            </div>
            {problem ? (
              <p role="status" className="text-sm text-destructive">
                {problem}
              </p>
            ) : null}
            {g.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {problem ? "Its rows are unknown." : `No ${noun} is declared or live here.`}
              </p>
            ) : (
              <Table
                aria-label={`${kind === "routes" ? "Routes" : "DNS records"} of ${g.source.instance}`}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>{kind === "routes" ? "Route" : "Record"}</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Declared</TableHead>
                    <TableHead>Live</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {g.rows.map((r) => (
                    <TableRow
                      key={"type" in r ? `${r.name} ${r.type}` : r.name}
                      data-state={r.state}
                    >
                      <TableCell className="mono font-medium">
                        {r.name}
                        {"type" in r ? (
                          <span className="ml-1 text-muted-foreground">{r.type}</span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <StatusBadge family="Network" state={r.state} />
                        {"detail" in r && r.detail ? (
                          <p className="m-0 mt-1 text-xs text-muted-foreground">{r.detail}</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Declared text={r.declared} label="Declared file" />
                      </TableCell>
                      <TableCell>
                        <Declared text={r.live} label="Live file" />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        );
      })}
    </section>
  );
}

export function NetworkTabPage({
  kind,
  loaderData,
}: {
  kind: "routes" | "records";
  loaderData: NetworkGroup<Row>[] | SignedOut;
}) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <NetworkTab kind={kind} groups={loaderData} />;
}
