import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { useCsrf } from "~/components/vm-actions";
import {
  type AuditEntry,
  actorLabel,
  formatTime,
  listAudit,
  planPath,
  type VerifyResult,
  verifyAudit,
} from "~/lib/api";
import type { Route } from "./+types/audit";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Audit - infra-plane" }];
}

export async function clientLoader() {
  return listAudit({});
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Audit</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

interface Filters {
  from: string;
  to: string;
  actor: string;
  vmid: string;
  outcome: string;
}
const AUDIT_OUTCOMES = ["allowed", "refused", "succeeded", "failed", "unknown"] as const;
const EMPTY: Filters = { from: "", to: "", actor: "", vmid: "", outcome: "" };

const toIso = (local: string): string => (local ? new Date(local).toISOString() : "");

export default function AuditPage({ loaderData }: Route.ComponentProps) {
  const csrf = useCsrf();
  const [form, setForm] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [entries, setEntries] = useState<AuditEntry[]>(loaderData.entries);
  const [cursor, setCursor] = useState<string | null>(loaderData.nextCursor);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState<VerifyResult | null>(null);

  useEffect(() => {
    setEntries(loaderData.entries);
    setCursor(loaderData.nextCursor);
  }, [loaderData]);

  async function run(filters: Filters, from: string | null) {
    setBusy(true);
    setError(null);
    try {
      const page = await listAudit({
        ...filters,
        from: toIso(filters.from),
        to: toIso(filters.to),
        cursor: from,
      });
      setEntries((prev) => (from ? [...prev, ...page.entries] : page.entries));
      setCursor(page.nextCursor);
      setApplied(filters);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  async function onVerify() {
    setBusy(true);
    setError(null);
    setVerify(null);
    try {
      setVerify(await verifyAudit(csrf));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold">Audit</h1>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={busy}
          onClick={() => void onVerify()}
        >
          Verify integrity
        </Button>
      </div>

      {verify ? (
        <p role="status" className="rounded-md border p-3 text-sm">
          {verify.intact
            ? "Chain intact"
            : `Broken at entry #${verify.firstBrokenSeq}: ${verify.reason}`}
        </p>
      ) : null}

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(form, null);
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="audit-from">From</Label>
          <Input id="audit-from" type="datetime-local" value={form.from} onChange={set("from")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-to">To</Label>
          <Input id="audit-to" type="datetime-local" value={form.to} onChange={set("to")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-actor">Actor</Label>
          <Input id="audit-actor" className="w-40" value={form.actor} onChange={set("actor")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-vm">VM</Label>
          <Input
            id="audit-vm"
            inputMode="numeric"
            placeholder="VMID"
            className="w-28"
            value={form.vmid}
            onChange={set("vmid")}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-outcome">Outcome</Label>
          <select
            id="audit-outcome"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={form.outcome}
            onChange={(e) => setForm((f) => ({ ...f, outcome: e.target.value }))}
          >
            <option value="">All</option>
            {AUDIT_OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={busy}>
          Filter
        </Button>
      </form>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No audit entries match.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Time</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Tool</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead>Plan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((en) => (
              <TableRow key={en.id}>
                <TableCell className="font-mono">{en.seq}</TableCell>
                <TableCell>{formatTime(en.at)}</TableCell>
                <TableCell>
                  {actorLabel(en.actor)}{" "}
                  <span className="text-muted-foreground">({en.surface})</span>
                </TableCell>
                <TableCell className="font-mono">{en.tool}</TableCell>
                <TableCell className="font-mono text-xs">
                  {en.target ? JSON.stringify(en.target) : "-"}
                </TableCell>
                <TableCell>
                  {en.outcome}
                  {en.reason ? <span className="text-muted-foreground"> ({en.reason})</span> : null}
                </TableCell>
                <TableCell>
                  {en.planId ? (
                    <Link to={planPath(en.planId)} className="text-sm underline">
                      View plan
                    </Link>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {cursor ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void run(applied, cursor)}
        >
          Load more
        </Button>
      ) : null}
    </section>
  );
}
