import { CAPACITY_STATES, type CapacityState } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { Link } from "react-router";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getStorageReport, isSignedOut, loadSignedIn, type StorageReportView } from "~/lib/api";
import {
  filterSubjects,
  SUBJECT_TYPE_LABEL,
  sortSubjects,
  subjectView,
  usageText,
} from "~/lib/storage";
import { useNowMs } from "~/lib/use-now";
import { storageReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.storage";

export const handle = { view: storageReportView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Storage - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(async () => ({ report: await getStorageReport() }));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Storage</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function StorageReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <StorageReport report={loaderData.report} />;
}

function StorageReport({ report }: { report: StorageReportView | null }) {
  const nowMs = useNowMs() || Date.now();
  const [instance, setInstance] = useState("");
  const [state, setState] = useState<CapacityState | "">("");
  if (report === null) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Storage</h1>
        <p className="text-sm text-muted-foreground">
          No storage is configured. Set IP_STORAGE_FILE (see docs/storage.md) to see shares, volumes
          and VM disks here.
        </p>
      </section>
    );
  }
  const all = report.subjects.map(subjectView);
  const rows = sortSubjects(filterSubjects(all, { instance, state }));
  const down = report.instances.filter((i) => !i.reachable);
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Storage</h1>
      {down.map((i) => (
        <p
          key={i.name}
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Storage instance {i.name} is unreachable{i.error ? ` (${i.error})` : ""}. Showing its last
          read
          {i.lastReadAt ? `, ${formatAgo(i.lastReadAt, nowMs)}` : ", which never succeeded"}.
        </p>
      ))}

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="storage-instance">Instance</Label>
          <select
            id="storage-instance"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={instance}
            onChange={(e) => setInstance(e.target.value)}
          >
            <option value="">All instances</option>
            {report.instances.map((i) => (
              <option key={i.name} value={i.name}>
                {i.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-state">State</Label>
          <select
            id="storage-state"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={state}
            onChange={(e) => setState(e.target.value as CapacityState | "")}
          >
            <option value="">All states</option>
            {CAPACITY_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No storage subject matches.</p>
      ) : (
        <div className="relative overflow-x-auto">
          <Table aria-label="Storage subjects">
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Use</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Fill date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} data-subject={r.key}>
                  <TableCell className="mono font-medium">
                    {r.href ? (
                      <Link to={r.href} className="underline-offset-2 hover:underline">
                        {r.name}
                      </Link>
                    ) : (
                      r.name
                    )}
                  </TableCell>
                  <TableCell>{SUBJECT_TYPE_LABEL[r.type]}</TableCell>
                  <TableCell className="tabular-nums">
                    {usageText(r.usedBytes, r.totalBytes)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge family="Capacity" state={r.capacity} />
                  </TableCell>
                  <TableCell className="tabular-nums">{r.fillDate?.slice(0, 10) ?? "-"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
