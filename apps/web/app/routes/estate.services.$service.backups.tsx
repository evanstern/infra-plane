import { BackupSubjectView } from "~/components/backup-subject";
import { DrillsSection } from "~/components/backups/drills-section";
import { SignInCard } from "~/components/sign-in-card";
import { getService, isSignedOut, loadSignedIn } from "~/lib/api";
import { loadBackupSubject } from "~/lib/backup-subject";
import { backupSubjectKey } from "~/lib/services";
import { useNowMs } from "~/lib/use-now";
import { serviceTabView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service.backups";

export const handle = { view: serviceTabView("backups") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} backups - infra-plane` }];
}

// The Backups tab is the built subject page for the subject the service answers to, as on a VM.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const entry = await loadSignedIn(() => getService(params.service));
  if (isSignedOut(entry)) return entry;
  const key = entry ? backupSubjectKey(entry) : null;
  if (!key) return { key: params.service, detail: null, canBackUp: false, missing: true };
  return loadBackupSubject(key);
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ServiceBackupsTab({ loaderData }: Route.ComponentProps) {
  const nowMs = useNowMs() || Date.now();
  if (isSignedOut(loaderData)) return <SignInCard />;
  // The Drills section is the VM one, for the subject's `service:<name>` key (spec 082 D7).
  const subject = loaderData.detail ? loaderData.key : null;
  return (
    <div className="space-y-6">
      <BackupSubjectView loaderData={loaderData} embedded />
      {subject?.startsWith("service:") ? <DrillsSection subject={subject} nowMs={nowMs} /> : null}
    </div>
  );
}
