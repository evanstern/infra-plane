// Try a search (spec 083, SPEC 7.4 Overview item 2): one query against this engine only, the hits
// as the engine gave them, and a fetch on a hit. It is a read the audit log keeps, never an
// answer: nothing here writes a conversation, an answer or a citation. Hits are a table from 700
// px up and stacked rows with a label before each value below it (additions proposal 5a.5): one
// set of elements, restyled, so there is one Fetch button per hit at any width.
import type { EngineDetail, EngineFetchResult, EngineSearchResult } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Input } from "@infra-plane/ui/components/ui/input";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { useCsrf } from "~/components/vm-actions";
import { tryFetchEngineItem, trySearchEngine } from "~/lib/api";
import { GONE_TEXT, searchStatusText, tryFailureText, unreachableText } from "~/lib/engines";

const CELL =
  "block px-3 py-1 before:mr-2 before:text-muted-foreground before:content-[attr(data-label)] nav:table-cell nav:py-2 nav:before:content-none";

function Failure({
  result,
}: {
  result: { outcome: "ok" | "failed" | "timed-out"; ms: number; error: string | null };
}) {
  if (result.outcome === "ok") return null;
  return (
    <p role="alert" className="text-sm text-[var(--fg-danger,inherit)]">
      {tryFailureText(result.outcome, result.ms, result.error)}
    </p>
  );
}

function FetchedItem({ result }: { result: EngineFetchResult }) {
  if (result.outcome !== "ok") return <Failure result={result} />;
  if (result.item === null) return <p className="text-sm">{GONE_TEXT}</p>;
  const item = result.item;
  return (
    <div data-slot="fetched-item" className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-medium">{item.title}</p>
      <p className="text-muted-foreground">
        Version <span className="mono">{item.version}</span>, updated {formatTime(item.updatedAt)}
        {item.url ? (
          <>
            {" "}
            <a href={item.url} className="underline" rel="noreferrer noopener" target="_blank">
              Open the original
            </a>
          </>
        ) : null}
      </p>
      <blockquote className="border-l-2 pl-3">
        <pre className="whitespace-pre-wrap break-words font-sans">{item.content}</pre>
        {item.truncated ? (
          <p className="mt-1 text-muted-foreground">Cut to the length an answer quotes.</p>
        ) : null}
      </blockquote>
      <p className="text-muted-foreground">Fetched in {result.ms} ms.</p>
    </div>
  );
}

export function TryASearch({ detail, nowMs }: { detail: EngineDetail; nowMs?: number }) {
  const csrf = useCsrf();
  const engine = detail.engine;
  const unreachable = engine.state === "unreachable";
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EngineSearchResult | null>(null);
  const [fetched, setFetched] = useState<Record<string, EngineFetchResult>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [fetching, setFetching] = useState<string | null>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q === "" || busy || unreachable) return;
    setBusy(true);
    setError(null);
    try {
      const next = await trySearchEngine(engine.name, q, csrf);
      // Results replace on each search; no history is kept (D7).
      setResult(next);
      setFetched({});
      setOpen(null);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  async function fetchHit(id: string) {
    setFetching(id);
    setOpen(id);
    setError(null);
    try {
      const got = await tryFetchEngineItem(engine.name, id, csrf);
      setFetched((m) => ({ ...m, [id]: got }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error");
    } finally {
      setFetching(null);
    }
  }

  const versionOf = (id: string): string => {
    const f = fetched[id]?.item;
    return f ? f.version : "on fetch";
  };

  return (
    <Card data-slot="try-a-search">
      <CardHeader>
        <CardTitle>
          <h2>Try a search</h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          One query to this engine only, as it answers. Recorded in the audit log as a read; never
          stored as an answer.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {unreachable ? (
          <p data-slot="try-unreachable" className="text-sm">
            {unreachableText(detail.lastAnsweredAt, nowMs ?? Date.now())}
          </p>
        ) : null}
        <form onSubmit={search} className="flex flex-wrap gap-2" aria-label="Try a search">
          <Input
            aria-label={`Search ${engine.name}`}
            placeholder="A query"
            value={query}
            maxLength={500}
            disabled={unreachable || busy}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button type="submit" disabled={unreachable || busy || query.trim() === ""}>
            {busy ? "Searching..." : "Search"}
          </Button>
        </form>

        {error ? (
          <p role="alert" className="text-sm">
            {error}
          </p>
        ) : null}

        {result ? (
          result.outcome === "ok" ? (
            <div className="space-y-2" data-slot="try-results">
              <p role="status" className="text-sm text-muted-foreground">
                {searchStatusText(result.hits.length, result.ms)}
              </p>
              {result.hits.length > 0 ? (
                <table className="w-full text-sm" aria-label="Hits">
                  <thead className="hidden nav:table-header-group">
                    <tr className="text-left text-muted-foreground">
                      <th scope="col" className="px-3 py-2 font-medium">
                        Rank
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Title
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Id
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Version
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Snippet
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        <span className="sr-only">Fetch</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="block nav:table-row-group">
                    {result.hits.map((h) => (
                      <tr
                        key={`${h.rank}:${h.id}`}
                        data-slot="hit-row"
                        data-hit={h.id}
                        className="mb-3 block rounded-lg border nav:mb-0 nav:table-row nav:rounded-none nav:border-0 nav:border-t"
                      >
                        <td data-label="Rank" className={CELL}>
                          {h.rank}
                        </td>
                        <td data-label="Title" className={CELL}>
                          {h.title}
                        </td>
                        <td data-label="Id" className={`${CELL} mono break-all`}>
                          {h.id}
                        </td>
                        <td data-label="Version" className={CELL}>
                          {versionOf(h.id)}
                        </td>
                        <td data-label="Snippet" className={`${CELL} break-words`}>
                          {h.snippet ?? ""}
                        </td>
                        <td className={CELL}>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={fetching === h.id}
                            aria-label={`Fetch ${h.title}`}
                            onClick={() => void fetchHit(h.id)}
                          >
                            {fetching === h.id ? "Fetching..." : "Fetch"}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {open && fetched[open] ? <FetchedItem result={fetched[open]} /> : null}
            </div>
          ) : (
            <Failure result={result} />
          )
        ) : null}
      </CardContent>
    </Card>
  );
}
