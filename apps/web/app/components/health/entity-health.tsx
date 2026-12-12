import { SignInCard } from "~/components/sign-in-card";
import type { EntityHealth } from "~/lib/api";
import { isSignedOut, type SignedOut } from "~/lib/api";
import { useNowMs } from "~/lib/use-now";
import { ExpirySection } from "./expiry-section";
import { ChecksSection, FindingsSection, HostMetrics, SourcesLine } from "./health-sections";
import { HygieneSection } from "./hygiene-section";

/** The Health tab body: the entity's checks, its host metrics, its findings (SPEC 7.2 order), then the host's hygiene (spec 048) and what expires on it (spec 065). */
export function EntityHealthTab({
  loaderData,
  hygieneEntity,
  expiryEntity,
}: {
  loaderData: EntityHealth | SignedOut;
  /** `vm:<vmid>` or `node:<name>`: shows the host hygiene section. Absent on stacks and services. */
  hygieneEntity?: string;
  /** The entity key(s) whose expiry items the Expiry section shows (spec 065); absent: no section. */
  expiryEntity?: string | readonly string[];
}) {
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
      {hygieneEntity ? <HygieneSection entity={hygieneEntity} nowMs={nowMs} /> : null}
      {expiryEntity ? <ExpirySection entity={expiryEntity} nowMs={nowMs} /> : null}
    </div>
  );
}
