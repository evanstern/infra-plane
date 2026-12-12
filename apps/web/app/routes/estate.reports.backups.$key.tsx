import { BackupSubjectView } from "~/components/backup-subject";
import { DrillsSection } from "~/components/backups/drills-section";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut } from "~/lib/api";
import { loadBackupSubject } from "~/lib/backup-subject";
import { useNowMs } from "~/lib/use-now";
import { backupSubjectView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.backups.$key";

export const handle = { view: backupSubjectView, assist: "estate.report.backups" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Backups ${params.key} - infra-plane` }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  // React Router decodes the param; the API client encodes it again.
  return loadBackupSubject(params.key);
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Backups</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function BackupSubjectPage({ loaderData }: Route.ComponentProps) {
  const nowMs = useNowMs() || Date.now();
  if (isSignedOut(loaderData)) return <SignInCard />;
  // A service subject carries the Drills section, as a VM's Backups tab does (spec 082 D7). The
  // backup.unproven "Plan a drill" action lands here for a service that is not in the catalog.
  const subject = loaderData.detail ? loaderData.key : null;
  return (
    <div className="space-y-6">
      <BackupSubjectView loaderData={loaderData} />
      {subject?.startsWith("service:") ? <DrillsSection subject={subject} nowMs={nowMs} /> : null}
    </div>
  );
}
