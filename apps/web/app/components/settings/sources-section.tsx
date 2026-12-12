// Settings > Sources (spec 071 D8): the context sources configured through IP_MCP_SOURCES_FILE,
// read-only. The configuration is data on disk, so nothing here edits it. Absent when no such
// source is configured, as the file is.
import type { SourceOutcome, SourceSettingsEntry } from "@infra-plane/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { getSourceSettings } from "~/lib/api";
import { useNowMs } from "~/lib/use-now";

const OUTCOME_TEXT: Record<SourceOutcome, string> = {
  ok: "Answered",
  failed: "Failed",
  "timed-out": "Did not respond in time",
  never: "Not searched yet",
};

const BASIS_TEXT: Record<SourceSettingsEntry["versionBasis"], string> = {
  exact: "Exact",
  "as-indexed": "As indexed",
  live: "Live",
};

function lastSearch(s: SourceSettingsEntry, nowMs: number): string {
  if (s.lastAt === null) return OUTCOME_TEXT[s.lastOutcome];
  const when =
    nowMs > 0 ? `${formatTime(s.lastAt)} (${formatAgo(s.lastAt, nowMs)})` : formatTime(s.lastAt);
  return `${OUTCOME_TEXT[s.lastOutcome]}, ${when}`;
}

export function SourcesSection() {
  const [sources, setSources] = useState<SourceSettingsEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const nowMs = useNowMs();
  useEffect(() => {
    let cancelled = false;
    getSourceSettings().then(
      (list) => {
        if (!cancelled) setSources(list.sources);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return (
      <Card data-slot="sources-settings">
        <CardHeader>
          <CardTitle>
            <h2>Sources</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p role="alert" className="text-sm text-destructive">
            The configured sources could not be read.
          </p>
        </CardContent>
      </Card>
    );
  }
  if (sources === null || sources.length === 0) return null;

  return (
    <Card data-slot="sources-settings">
      <CardHeader>
        <CardTitle>
          <h2>Sources</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Search sources added through the sources file. A personal source is searched only when you
          switch on Personal sources for a question.
        </p>
        <div className="overflow-x-auto">
          <Table aria-label="Configured sources">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Personal</TableHead>
                <TableHead>Versions</TableHead>
                <TableHead>Last search</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sources.map((s) => (
                <TableRow key={s.name} data-slot="source-row">
                  <TableCell className="mono font-medium">{s.name}</TableCell>
                  <TableCell>{s.kind === "document" ? "Documents" : "Live state"}</TableCell>
                  <TableCell>{s.personal ? "Yes" : "No"}</TableCell>
                  <TableCell>{BASIS_TEXT[s.versionBasis]}</TableCell>
                  <TableCell>{lastSearch(s, nowMs)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
