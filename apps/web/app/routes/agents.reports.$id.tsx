import type { ReportFact, ReportSection, ReportSentence } from "@infra-plane/contracts";
import { CitationChip } from "@infra-plane/ui/components/ds/citation-chip";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import {
  formatTime,
  getReport,
  isSignedOut,
  loadSignedIn,
  type Report,
  type SignedOut,
} from "~/lib/api";
import { factDomId, periodText } from "~/lib/reports";
import type { Route } from "./+types/agents.reports.$id";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Weekly digest - infra-plane" }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getReport(params.id));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Weekly digest</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function ReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <ReportPageView report={loaderData as Exclude<typeof loaderData, SignedOut>} />;
}

function ReportPageView({ report }: { report: Report }) {
  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <Link to="/agents" className="text-sm text-fg-accent underline-offset-2 hover:underline">
          Automation
        </Link>
        <h1 className="text-2xl font-semibold">Weekly digest</h1>
      </div>

      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-fg-muted">Period</dt>
        <dd data-slot="report-period">{periodText(report.period)}</dd>
        <dt className="text-fg-muted">Written</dt>
        <dd>{formatTime(report.createdAt)}</dd>
        {report.model ? (
          <>
            <dt className="text-fg-muted">Overviews by</dt>
            <dd className="mono">{report.model}</dd>
          </>
        ) : null}
      </dl>

      {report.note ? (
        <p
          data-slot="report-note"
          role="note"
          className="max-w-xl rounded-md border bg-bg-sunken p-3 text-sm text-fg-muted"
        >
          {report.note}
        </p>
      ) : null}

      {report.sections.map((s) => (
        <SectionView key={s.id} section={s} report={report} />
      ))}
    </section>
  );
}

function SectionView({ section, report }: { section: ReportSection; report: Report }) {
  const [highlight, setHighlight] = useState<string | null>(null);
  const byHandle = new Map(section.facts.map((f) => [f.handle, f]));
  const headingId = `section-${section.id}`;

  const open = (handle: string) => {
    setHighlight(handle);
    document.getElementById(factDomId(section.id, handle))?.scrollIntoView?.({ block: "center" });
  };

  return (
    <section
      aria-labelledby={headingId}
      data-slot="report-section"
      data-section={section.id}
      className="space-y-3"
    >
      <h2 id={headingId} className="text-lg font-semibold">
        {section.title}
        <span className="ml-2 text-sm font-normal text-fg-muted tabular-nums">
          {section.facts.length + section.omitted}
        </span>
      </h2>

      {section.overview.length > 0 ? (
        <p data-slot="report-overview" className="max-w-prose text-base">
          {section.overview.map((sentence, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: sentences are positional and never reorder
            <Fragment key={i}>
              <OverviewSentence
                sentence={sentence}
                section={section}
                byHandle={byHandle}
                createdAt={report.createdAt}
                onOpen={open}
              />{" "}
            </Fragment>
          ))}
        </p>
      ) : null}

      {section.facts.length === 0 ? (
        <p className="text-sm text-fg-muted">Nothing in this period.</p>
      ) : (
        <ul aria-label={`${section.title} facts`} className="rounded-md border">
          {section.facts.map((f) => (
            <FactRow
              key={f.handle}
              fact={f}
              sectionId={section.id}
              highlighted={highlight === f.handle}
            />
          ))}
        </ul>
      )}

      {section.omitted > 0 ? (
        <p data-slot="report-omitted" className="text-sm text-fg-muted">
          and {section.omitted} more
          {section.moreLink ? (
            <>
              {" "}
              <Link
                to={section.moreLink}
                className="text-fg-accent underline-offset-2 hover:underline"
              >
                See them at the source
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}

function OverviewSentence({
  sentence,
  section,
  byHandle,
  createdAt,
  onOpen,
}: {
  sentence: ReportSentence;
  section: ReportSection;
  byHandle: Map<string, ReportFact>;
  createdAt: string;
  onOpen: (handle: string) => void;
}) {
  return (
    <>
      {sentence.text}
      {sentence.citations.map((handle) => {
        const f = byHandle.get(handle);
        if (!f) return null;
        return (
          <CitationChip
            key={handle}
            handle={handle}
            state="supported"
            snippet={f.text}
            source={`${section.title}: ${f.entity ?? f.sourceId}`}
            version={null}
            kind="live"
            updatedAt={f.at ?? createdAt}
            {...(f.link ? { href: f.link } : {})}
            onOpen={() => onOpen(handle)}
          />
        );
      })}
    </>
  );
}

function FactRow({
  fact,
  sectionId,
  highlighted,
}: {
  fact: ReportFact;
  sectionId: string;
  highlighted: boolean;
}) {
  return (
    <li
      id={factDomId(sectionId, fact.handle)}
      data-slot="report-fact"
      data-highlighted={highlighted ? "true" : undefined}
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b px-4 py-2 text-sm last:border-b-0 data-[highlighted=true]:bg-bg-sunken"
    >
      <span className="mono text-fg-muted">{fact.handle}</span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {fact.link ? (
          <Link to={fact.link} className="text-fg-accent underline-offset-2 hover:underline">
            {fact.text}
          </Link>
        ) : (
          fact.text
        )}
      </span>
      {fact.at ? (
        <span className="whitespace-nowrap text-fg-muted">{formatTime(fact.at)}</span>
      ) : null}
    </li>
  );
}
