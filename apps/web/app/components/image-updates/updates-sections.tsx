// The Updates page's sections (spec 075 US4): each source's state and the last read, the filters,
// and the findings by stack. Counts and words only; the findings carry names, tags and notes.
import type { ImageSourceState, ImageUpdateType } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import type { ImageUpdatesResponse, ImageUpdateView } from "~/lib/api";
import {
  groupByStack,
  NO_READ_HINT,
  sourceWord,
  UPDATE_TYPES,
  type UpdateFilter,
} from "~/lib/image-updates";
import { UpdateCard } from "./update-parts";

/** "Last read <ago>" and, per source, its state, what it found and what it could not check. */
export function SourcesSection({
  response,
  nowMs,
}: {
  response: Pick<ImageUpdatesResponse, "sources" | "lastCheck">;
  nowMs: number;
}) {
  const { sources, lastCheck } = response;
  return (
    <section aria-label="Sources" className="space-y-2">
      {lastCheck === null ? (
        <p data-slot="last-read" className="text-sm text-muted-foreground">
          {NO_READ_HINT}
        </p>
      ) : (
        <p data-slot="last-read" className="text-sm">
          Last read{" "}
          <time dateTime={lastCheck.at} title={formatTime(lastCheck.at)}>
            {nowMs > 0 ? formatAgo(lastCheck.at, nowMs) : formatTime(lastCheck.at)}
          </time>
        </p>
      )}
      <ul aria-label="Sources" className="m-0 list-none space-y-1 p-0 text-sm">
        {sources.map((s) => (
          <SourceRow key={s.id} source={s} />
        ))}
      </ul>
    </section>
  );
}

function SourceRow({ source }: { source: ImageSourceState }) {
  return (
    <li className="space-y-0.5">
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="mono">{source.id}</span>
        <span className="text-muted-foreground">({source.adapter})</span>
        <StatusBadge
          family="Node"
          state={source.state === "ok" ? "online" : "offline"}
          detail={sourceWord(source)}
        />
        <span className="text-muted-foreground">
          {source.findings} update{source.findings === 1 ? "" : "s"}
        </span>
      </span>
      {source.notComparable > 0 ? (
        <p className="text-xs text-muted-foreground">
          {source.notComparable} tag{source.notComparable === 1 ? "" : "s"} could not be compared
          (not version-shaped).
        </p>
      ) : null}
      {source.notChecked.length > 0 ? (
        <ul
          aria-label={`Not checked by ${source.id}`}
          className="m-0 list-none p-0 text-xs text-muted-foreground"
        >
          {source.notChecked.map((n) => (
            <li key={n.image}>
              Not checked: <span className="mono">{n.image}</span> ({n.reason})
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The two filters: update type and source. A native select keeps it keyboard and screen reader friendly. */
export function Filters({
  filter,
  sources,
  onChange,
}: {
  filter: UpdateFilter;
  sources: readonly ImageSourceState[];
  onChange: (next: UpdateFilter) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-sm">
      <label className="inline-flex items-center gap-2">
        Update type
        <select
          className="rounded-md border bg-background px-2 py-1"
          value={filter.type}
          onChange={(e) => onChange({ ...filter, type: e.target.value as ImageUpdateType | "" })}
        >
          <option value="">All</option>
          {UPDATE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className="inline-flex items-center gap-2">
        Source
        <select
          className="rounded-md border bg-background px-2 py-1"
          value={filter.source}
          onChange={(e) => onChange({ ...filter, source: e.target.value })}
        >
          <option value="">All</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The findings by stack. An update used by two stacks shows under each. */
export function UpdatesByStack({
  findings,
  selected,
  onOpened,
}: {
  findings: readonly ImageUpdateView[];
  selected: string | null;
  onOpened: () => void;
}) {
  const groups = groupByStack(findings);
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section
          key={g.key}
          aria-label={g.key === "" ? "No declared stack" : g.key}
          className="space-y-2"
        >
          <h2 className="mono text-lg font-semibold">
            {g.key === "" ? "No declared stack" : g.key}
          </h2>
          <div className="space-y-3">
            {g.findings.map((f) => (
              <UpdateCard key={f.id} update={f} selected={f.id === selected} onOpened={onOpened} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
