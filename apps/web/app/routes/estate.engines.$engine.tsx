import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link, Outlet } from "react-router";
import { PersonalTag } from "~/components/engines/adapter-tag";
import { NeedsYou } from "~/components/needs-you";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getEngine, isSignedOut, loadSignedIn } from "~/lib/api";
import type { EngineLayoutData } from "~/lib/engine-layout";
import { ENGINES_CRUMB, engineAddress } from "~/lib/engines";
import { engineBrief } from "~/lib/entity-brief";
import { loadNeedsYou } from "~/lib/needs-you";
import { engineView } from "~/lib/views";
import type { Route } from "./+types/estate.engines.$engine";

export const handle = { view: engineView, assist: "estate.engine" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Context engine ${params.engine} - infra-plane` }];
}

// The engine's frame: its header and tab list. Overview, Retrieval, Health and Changes.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [detail, needsYou] = await Promise.all([
      getEngine(params.engine),
      // The entity's open Inbox items for "Needs you"; a failed read shows none (spec 142).
      loadNeedsYou(`engine:${params.engine}`),
    ]);
    return { detail, engine: params.engine, needsYou };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Context engine</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

const TABS = ["overview", "retrieval", "health", "changes"];

export default function EngineLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { detail, engine, needsYou = [] } = loaderData;

  if (!detail) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Context engine not found</h1>
        <p className="text-sm text-muted-foreground">No context engine is named {engine}.</p>
        <Link to={ENGINES_CRUMB.to} className="text-sm underline">
          Back to context engines
        </Link>
      </section>
    );
  }

  const context: EngineLayoutData = { detail };
  const e = detail.engine;
  const brief = engineBrief(detail);
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="engine"
        base={engineAddress(e.name)}
        shown={TABS}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          ENGINES_CRUMB,
          { label: e.name, to: engineAddress(e.name) },
        ]}
        name={e.name}
        flags={
          e.state === "unreachable" ? { overview: { family: "Engine", state: "unreachable" } } : {}
        }
        pills={
          <>
            <StatusBadge family="Engine" state={e.state} />
            {e.personal ? <PersonalTag /> : null}
          </>
        }
        sentence={brief.sentence}
        facts={brief.facts}
        details={brief.details}
        needsYou={<NeedsYou items={needsYou} />}
      />
      <Outlet context={context} />
    </div>
  );
}
