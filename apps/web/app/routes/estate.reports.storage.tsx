import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { HardDrive, Server, Share2 } from "lucide-react";
import { ReportFrame, ReportRows } from "~/components/reports/report-frame";
import { ReportRow } from "~/components/reports/report-row";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getStorageReport, isSignedOut, loadSignedIn, type StorageReportView } from "~/lib/api";
import {
  SUBJECT_TYPE_LABEL,
  type SubjectView,
  sortSubjects,
  subjectView,
  usageText,
} from "~/lib/storage";
import { storageNeeds, storageSentence, storageWords } from "~/lib/storage-words";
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

const TYPE_ICON = { share: Share2, volume: HardDrive, "vm-disk": Server } as const;

function StorageReport({ report }: { report: StorageReportView | null }) {
  const nowMs = useNowMs() || Date.now();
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
  const all = sortSubjects(report.subjects.map(subjectView));
  const down = new Set(report.instances.filter((i) => !i.reachable).map((i) => i.name));
  const needs = storageNeeds(all, down);
  const list = (items: readonly SubjectView[], showWhy: boolean) => (
    <ReportRows>
      {items.map((r) => (
        <ReportRow
          key={r.key}
          subject={r.key}
          href={r.href}
          icon={TYPE_ICON[r.type]}
          iconLabel={SUBJECT_TYPE_LABEL[r.type]}
          name={r.name}
          why={showWhy ? storageWords(r, down) : undefined}
          flagged={needs.includes(r)}
          trailing={
            <span className="inline-flex items-center gap-2">
              <span className="tabular-nums">{usageText(r.usedBytes, r.totalBytes)}</span>
              {showWhy ? null : <StatusBadge family="Capacity" state={r.capacity} />}
            </span>
          }
        />
      ))}
    </ReportRows>
  );
  return (
    <ReportFrame
      title="Storage"
      sentence={storageSentence(all, needs.length)}
      readAt={report.readAt}
      sources={report.instances.map((i) => ({
        name: i.name,
        reachable: i.reachable,
        lastReadAt: i.lastReadAt,
        detail: i.reachable ? undefined : (i.error ?? undefined),
      }))}
      nowMs={nowMs}
      needsCount={needs.length}
      allCount={all.length}
      needs={list(needs, true)}
      all={list(all, false)}
      emptyAll="No storage subject yet. Shares, volumes and VM disks appear here."
      sourcesTestId="storage-sources"
    />
  );
}
