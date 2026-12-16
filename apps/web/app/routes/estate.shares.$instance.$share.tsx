import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link, Outlet } from "react-router";
import { NeedsYou } from "~/components/needs-you";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getStorageProbes, getStorageShare, isSignedOut, loadSignedIn } from "~/lib/api";
import { shareBrief } from "~/lib/entity-brief";
import { loadNeedsYou } from "~/lib/needs-you";
import type { ShareLayoutData } from "~/lib/share-layout";
import { instanceAddress, SHARES_ADDRESS, shareAddress } from "~/lib/storage";
import { shareView } from "~/lib/views";
import type { Route } from "./+types/estate.shares.$instance.$share";

export const handle = { view: shareView };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Share ${params.instance}/${params.share} - infra-plane` }];
}

// The share's frame: its header and tab list. All four tabs show; Dependencies says what fills it.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [detail, probes, needsYou] = await Promise.all([
      getStorageShare(params.instance, params.share),
      getStorageProbes().catch(() => []),
      // The entity's open Inbox items for "Needs you"; a failed read shows none (spec 142).
      loadNeedsYou(`share:${params.instance}/${params.share}`),
    ]);
    return {
      detail,
      remountAvailable: probes.some((p) => p.remount),
      instance: params.instance,
      share: params.share,
      needsYou,
    };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Share</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

const TABS = ["overview", "health", "dependencies", "changes"];

export default function ShareLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { detail, remountAvailable, instance, share, needsYou = [] } = loaderData;

  if (!detail) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Share not found</h1>
        <p className="text-sm text-muted-foreground">
          No share {instance}/{share} is reported by a storage instance.
        </p>
        <Link to="/estate" className="text-sm underline">
          Back to Estate
        </Link>
      </section>
    );
  }

  const context: ShareLayoutData = { detail, remountAvailable };
  const s = detail.share;
  const brief = shareBrief(detail);
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="share"
        mapKey={`share:${s.instance}/${s.name}`}
        base={shareAddress(s.instance, s.name)}
        shown={TABS}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          { label: "Shares", to: SHARES_ADDRESS },
          { label: s.instance, to: instanceAddress(s.instance) },
          { label: s.name, to: shareAddress(s.instance, s.name) },
        ]}
        name={`${s.instance}/${s.name}`}
        pills={<StatusBadge family="Capacity" state={s.capacity} />}
        sentence={brief.sentence}
        facts={brief.facts}
        details={brief.details}
        needsYou={<NeedsYou items={needsYou} />}
      />
      <Outlet context={context} />
    </div>
  );
}
