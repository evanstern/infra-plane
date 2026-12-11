import { BackupSubjectView } from "~/components/backup-subject";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut } from "~/lib/api";
import { loadBackupSubject } from "~/lib/backup-subject";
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
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <BackupSubjectView loaderData={loaderData} embedded />;
}
