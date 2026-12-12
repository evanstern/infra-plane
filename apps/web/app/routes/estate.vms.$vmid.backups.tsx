import { useParams } from "react-router";
import { BackupSubjectView } from "~/components/backup-subject";
import { DrillsSection } from "~/components/backups/drills-section";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut } from "~/lib/api";
import { loadBackupSubject } from "~/lib/backup-subject";
import { useNowMs } from "~/lib/use-now";
import { vmTabView } from "~/lib/views";
import type { Route } from "./+types/estate.vms.$vmid.backups";

export const handle = { view: vmTabView("backups") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} backups - infra-plane` }];
}

// The Backups tab is the built subject page for `vm:<id>`, moved here whole.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadBackupSubject(`vm:${params.vmid}`);
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function VmBackupsTab({ loaderData }: Route.ComponentProps) {
  const nowMs = useNowMs() || Date.now();
  const params = useParams();
  if (isSignedOut(loaderData)) return <SignInCard />;
  const vmid = Number(params.vmid);
  return (
    <div className="space-y-6">
      <BackupSubjectView loaderData={loaderData} embedded />
      {loaderData.detail && Number.isInteger(vmid) ? (
        <DrillsSection subject={`vm:${vmid}`} vmid={vmid} nowMs={nowMs} />
      ) : null}
    </div>
  );
}
