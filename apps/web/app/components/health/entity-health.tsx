import { SignInCard } from "~/components/sign-in-card";
import type { EntityHealth } from "~/lib/api";
import { isSignedOut, type SignedOut } from "~/lib/api";
import { useNowMs } from "~/lib/use-now";
import { ChecksSection, FindingsSection, HostMetrics, SourcesLine } from "./health-sections";

/** The Health tab body: the entity's checks, its host metrics, its findings (SPEC 7.2 order). */
export function EntityHealthTab({ loaderData }: { loaderData: EntityHealth | SignedOut }) {
  const nowMs = useNowMs() || Date.now();
  if (isSignedOut(loaderData)) return <SignInCard />;
  return (
    <div className="space-y-6">
      <SourcesLine sources={loaderData.sources} nowMs={nowMs} />
      <ChecksSection
        checks={loaderData.checks}
        nowMs={nowMs}
        empty="No checks cover this entity."
      />
      <HostMetrics metrics={loaderData.metrics} />
      <FindingsSection
        findings={loaderData.findings}
        heading="Findings"
        empty="No findings for this entity."
      />
    </div>
  );
}
