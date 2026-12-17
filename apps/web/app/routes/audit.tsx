import { AuditRow, IntegrityBanner } from "@infra-plane/ui/components/ds/audit-row";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useEffect, useState } from "react";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  type AuditEntry,
  downloadAuditSpans,
  isSignedOut,
  listAudit,
  loadSignedIn,
  type SignedOut,
  type VerifyResult,
  verifyAudit,
} from "~/lib/api";
import { auditView } from "~/lib/views";
import type { Route } from "./+types/audit";

export const handle = { view: auditView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Audit - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => listAudit({ kind: "change" }));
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
  surface: string;
  /** "change" shows changes and decisions; "" shows everything (spec 101 D3). */
  kind: string;
}
const AUDIT_OUTCOMES = [
  "allowed",
  "refused",
  "succeeded",
  "failed",
  "unknown",
  "input_required",
] as const;
const AUDIT_SURFACES = ["ui", "mcp", "gateway", "system"] as const;
const EMPTY: Filters = {
  from: "",
  to: "",
  actor: "",
  vmid: "",
  outcome: "",
  surface: "",
  kind: "change",
};

const toIso = (local: string): string => (local ? new Date(local).toISOString() : "");

export default function AuditPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <AuditView loaderData={loaderData} />;
}

function AuditView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const csrf = useCsrf();
  const [form, setForm] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [entries, setEntries] = useState<AuditEntry[]>(loaderData.entries);
  const [cursor, setCursor] = useState<string | null>(loaderData.nextCursor);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [exported, setExported] = useState<string | null>(null);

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

  /** Downloads the rows the current filters show as OpenTelemetry spans (ADR-0111). */
  async function onExport() {
    setBusy(true);
    setError(null);
    setExported(null);
    try {
      const file = await downloadAuditSpans({
        from: toIso(applied.from),
        to: toIso(applied.to),
        actor: applied.actor,
        vmid: applied.vmid,
        outcome: applied.outcome,
        surface: applied.surface,
        kind: applied.kind,
      });
      const url = URL.createObjectURL(new Blob([file.text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "audit-spans.json";
      link.click();
      URL.revokeObjectURL(url);
      setExported(
        file.truncated
          ? `Exported ${file.rows} rows, the newest ${file.limit} of this range. Narrow the range to get the older rows${
              file.nextToSeq === null ? "" : ` (continue at entry #${file.nextToSeq} and below)`
            }.`
          : `Exported ${file.rows} rows as spans (limit ${file.limit} rows per export).`,
      );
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void onExport()}
        >
          Export spans
        </Button>
      </div>
      {exported ? (
        <p role="status" className="text-sm text-muted-foreground">
          {exported}
        </p>
      ) : null}

      {verify ? <IntegrityBanner result={verify} /> : null}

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
        <div className="space-y-1.5">
          <Label htmlFor="audit-surface">Surface</Label>
          <select
            id="audit-surface"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={form.surface}
            onChange={(e) => setForm((f) => ({ ...f, surface: e.target.value }))}
          >
            <option value="">All</option>
            {AUDIT_SURFACES.map((o) => (
              <option key={o} value={o}>
                {o === "gateway" ? "Gateway" : o}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-kind">Show</Label>
          <select
            id="audit-kind"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={form.kind}
            onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}
          >
            <option value="change">Changes and decisions</option>
            <option value="">Everything</option>
          </select>
        </div>
        <Button type="submit" disabled={busy}>
          Filter
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">
        Repeated reads are written once per window. Entries written before this release have no kind
        and appear under Everything only.
      </p>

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
              <TableHead>Surface</TableHead>
              <TableHead>Tool</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Outcome</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Hash</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((en) => (
              <AuditRow
                key={en.id}
                entry={en}
                broken={verify !== null && !verify.intact && en.seq === verify.firstBrokenSeq}
              />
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
