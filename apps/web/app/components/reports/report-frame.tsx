import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@infra-plane/ui/components/ui/tabs";
import { formatAgo } from "@infra-plane/ui/lib/format";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { TreeButton } from "~/components/shell/tree-drawer";
import { nextTabSearch, type ReportTab, reportTab } from "~/lib/report-shape";

/** One place a report reads from. `detail` is extra text for the unfolded sources line. */
export interface ReportSource {
  name: string;
  reachable: boolean;
  lastReadAt: string | null;
  detail?: string;
}

/**
 * The shape of an Estate report (spec 158): the title, one sentence, a sources line folded to one
 * line (a source that is down is an alert above the sentence), and two tabs, Needs you and All. The
 * caller supplies the sentence and the rows; the frame keeps the tab in `?tab=` so Back and links
 * keep it.
 */
export function ReportFrame({
  title,
  sentence,
  readAt,
  sources,
  nowMs,
  needsCount,
  allCount,
  needs,
  all,
  emptyAll,
  aside,
  sourcesTestId = "report-sources",
  noSourcesText = "No sources configured",
}: {
  title: string;
  sentence: string;
  readAt: string | null;
  sources: readonly ReportSource[];
  nowMs: number;
  needsCount: number;
  allCount: number;
  /** The rows of the Needs you tab. */
  needs: ReactNode;
  /** The rows of the All tab. */
  all: ReactNode;
  /** What the All tab says when it has no rows. */
  emptyAll: string;
  /** Anything that sits between the sentence and the tabs, such as an assistant filter line. */
  aside?: ReactNode;
  sourcesTestId?: string;
  /** The sources line for a report with no sources of its own (Hygiene reads hosts, not sources). */
  noSourcesText?: string;
}) {
  const [search, setSearch] = useSearchParams();
  const tab = reportTab(search, needsCount);
  const unreachable = sources.filter((s) => !s.reachable);
  const count = sources.length;
  const summary =
    count === 0
      ? noSourcesText
      : `${readAt ? `Read ${formatAgo(readAt, nowMs)}` : "Not read yet"} from ${count} ${count === 1 ? "source" : "sources"}`;

  return (
    <section className="space-y-4">
      <TreeButton />
      <h1 className="text-2xl font-semibold">{title}</h1>

      {unreachable.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {unreachable.map((s) => (
            <p key={s.name}>
              Source {s.name} is unreachable. Its subjects show data last read{" "}
              {s.lastReadAt ? formatAgo(s.lastReadAt, nowMs) : "never"}.
            </p>
          ))}
        </div>
      ) : null}

      <p data-testid="report-sentence" className="text-base">
        {sentence}
      </p>

      <details data-testid={sourcesTestId} className="text-sm text-muted-foreground">
        <summary className="cursor-pointer">{summary}</summary>
        <ul className="mt-2 space-y-1">
          {sources.map((s) => (
            <li key={s.name} className="flex flex-wrap items-center gap-2">
              <span className="mono text-foreground">{s.name}</span>
              <StatusBadge family="Node" state={s.reachable ? "online" : "offline"} />
              {s.detail ? <span>{s.detail}</span> : null}
            </li>
          ))}
        </ul>
      </details>

      {aside}

      <Tabs
        value={tab}
        onValueChange={(value) =>
          setSearch(nextTabSearch(search, value as ReportTab, needsCount), { replace: true })
        }
      >
        <TabsList aria-label={`${title} views`}>
          <TabsTrigger value="needs">
            Needs you <span className="mono text-xs">{needsCount}</span>
          </TabsTrigger>
          <TabsTrigger value="all">
            All <span className="mono text-xs">{allCount}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="needs">
          {needsCount === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">Nothing needs you.</p>
          ) : (
            needs
          )}
        </TabsContent>
        <TabsContent value="all">
          {allCount === 0 ? <p className="py-2 text-sm text-muted-foreground">{emptyAll}</p> : all}
        </TabsContent>
      </Tabs>
    </section>
  );
}

/** A report's list of rows: each row a full-width link, one line (wrapping on a narrow screen). */
export function ReportRows({ children }: { children: ReactNode }) {
  return <ul className="divide-y rounded-md border">{children}</ul>;
}
