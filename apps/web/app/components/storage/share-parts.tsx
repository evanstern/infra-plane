// The parts of the Shares pages (spec 082): the re-scan button, an instance's summary, its table of
// shares (discovered and declared, with the permission reason of a declared share that is not
// visible) and the "Add a share" form. Each part reports a change through a callback, so the
// Shares page, an instance page and Settings all reload their own data.
import type { InstanceShares, ShareEntry, StorageInstanceView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useId, useState } from "react";
import { Link } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { declareShare, removeDeclaredShare, rescanStorage } from "~/lib/api";
import {
  bytesText,
  instanceAddress,
  instanceHealthText,
  lastScannedText,
  nextScanText,
  shareAddress,
  shareCountText,
  usageText,
} from "~/lib/storage";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/** "Re-scan" for one instance, or for all of them when `instance` is null (spec 082 D2). */
export function RescanButton({
  instance,
  label,
  onDone,
}: {
  instance: string | null;
  label?: string;
  onDone: () => void;
}) {
  const csrf = useCsrf();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = label ?? (instance === null ? "Re-scan all" : "Re-scan");

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await rescanStorage(instance, csrf);
      onDone();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={instance === null ? text : `${text} ${instance}`}
        onClick={() => void run()}
      >
        {busy ? "Re-scanning..." : text}
      </Button>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** The instance's health, share count and scan times, and the File Station note when it applies. */
export function InstanceSummary({
  instance,
  note,
  stale,
  nowMs,
}: {
  instance: StorageInstanceView;
  note: string | null;
  stale: boolean;
  nowMs: number;
}) {
  return (
    <div className="space-y-1 text-sm" data-slot="instance-summary">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge family="Check" state={instance.reachable ? "up" : "down"} />
        <span>{instanceHealthText(instance)}</span>
        <span className="text-muted-foreground">{shareCountText(instance)}</span>
      </p>
      <p className="text-muted-foreground" data-slot="scan-times">
        <span data-slot="last-scanned">{lastScannedText(instance.lastScanAt, nowMs)}</span>
        {" · "}
        <span data-slot="next-scan">{nextScanText(instance.nextScanAt)}</span>
      </p>
      {stale ? (
        <p role="status" className="text-muted-foreground">
          The last scan failed; these are the shares from the last good read.
        </p>
      ) : null}
      {note ? (
        <p data-slot="mode-note" className="text-muted-foreground">
          {note}
        </p>
      ) : null}
    </div>
  );
}

function EntryActions({
  instance,
  entry,
  onChanged,
}: {
  instance: string;
  entry: ShareEntry;
  onChanged: () => void;
}) {
  const csrf = useCsrf();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (entry.declared === null) return null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  // A declaration from the file cannot be removed, only disabled (ADR-0043).
  const button =
    entry.declared === "file" ? (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`${entry.disabled ? "Enable" : "Disable"} the declaration of ${entry.name}`}
        onClick={() =>
          void run(() =>
            declareShare(instance, { name: entry.name, disabled: !entry.disabled }, csrf),
          )
        }
      >
        {entry.disabled ? "Enable" : "Disable"}
      </Button>
    ) : (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`Remove the declaration of ${entry.name}`}
        onClick={() => void run(() => removeDeclaredShare(instance, entry.name, csrf))}
      >
        Remove
      </Button>
    );
  return (
    <div className="flex flex-col items-end gap-1">
      {button}
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}

const sourceText = (entry: ShareEntry): string =>
  entry.declared === null
    ? "Discovered"
    : entry.declared === "file"
      ? "Declared (file)"
      : "Declared (app)";

/** One instance's shares, discovered and declared, with the reason a hidden one is hidden. */
export function ShareEntriesTable({
  instance,
  entries,
  onChanged,
}: {
  instance: string;
  entries: readonly ShareEntry[];
  onChanged: () => void;
}) {
  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No shared folder is listed for {instance} yet. Add one by name if you expect it.
      </p>
    );
  }
  return (
    <div className="relative overflow-x-auto">
      <Table aria-label={`Shares of ${instance}`}>
        <TableHeader>
          <TableRow>
            <TableHead>Share</TableHead>
            <TableHead>Visibility</TableHead>
            <TableHead>Use</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((e) => (
            <TableRow key={e.key} data-share={e.key} data-visibility={e.visibility}>
              <TableCell className="mono align-top font-medium">
                {e.share ? (
                  <Link
                    to={shareAddress(instance, e.name)}
                    className="underline-offset-2 hover:underline"
                  >
                    {e.name}
                  </Link>
                ) : (
                  e.name
                )}
                {e.note ? (
                  <span className="block font-sans text-xs font-normal text-muted-foreground">
                    {e.note}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="align-top">
                {e.visibility === "visible" ? (
                  "Visible"
                ) : e.disabled ? (
                  <span className="text-muted-foreground">Disabled</span>
                ) : (
                  <span className="font-medium" data-slot="not-visible">
                    Not visible
                  </span>
                )}
                {e.reason ? (
                  <div
                    className="mt-1 max-w-xl space-y-1 font-sans text-xs font-normal text-muted-foreground"
                    data-slot="share-reason"
                    data-reason={e.reason.code}
                  >
                    <p>{e.reason.summary}</p>
                    <p>
                      <span className="font-medium">To fix: </span>
                      {e.reason.fix}
                    </p>
                  </div>
                ) : null}
              </TableCell>
              <TableCell className="tabular-nums align-top">
                {e.share ? usageText(e.share.usedBytes, e.share.quotaBytes) : "-"}
              </TableCell>
              <TableCell className="align-top">
                {e.share ? <StatusBadge family="Capacity" state={e.share.capacity} /> : "-"}
              </TableCell>
              <TableCell className="align-top">{sourceText(e)}</TableCell>
              <TableCell className="align-top">
                <EntryActions instance={instance} entry={e} onChanged={onChanged} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** "Add a share": declares a share by name for one instance (spec 082 D3). */
export function AddShareForm({
  instances,
  instance,
  onAdded,
}: {
  /** The instances to pick from when `instance` is not fixed. */
  instances: readonly string[];
  /** A fixed instance (the instance page); null shows a picker (Settings). */
  instance: string | null;
  onAdded: () => void;
}) {
  const csrf = useCsrf();
  const id = useId();
  const [picked, setPicked] = useState(instances[0] ?? "");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const target = instance ?? picked;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim() === "" || target === "") return;
    setBusy(true);
    setError(null);
    try {
      await declareShare(
        target,
        { name: name.trim(), ...(note.trim() !== "" ? { note: note.trim() } : {}) },
        csrf,
      );
      setName("");
      setNote("");
      onAdded();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="flex flex-wrap items-end gap-3"
      aria-label="Add a share"
    >
      {instance === null ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-instance`}>Instance</Label>
          <select
            id={`${id}-instance`}
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
          >
            {instances.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-name`}>Share name</Label>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="downloads"
          className="w-56"
          autoComplete="off"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-note`}>Note (optional)</Label>
        <Input
          id={`${id}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-64"
          autoComplete="off"
        />
      </div>
      <Button type="submit" size="sm" disabled={busy || name.trim() === "" || target === ""}>
        Add a share
      </Button>
      {error ? (
        <span role="alert" className="w-full text-sm text-destructive">
          {error}
        </span>
      ) : null}
    </form>
  );
}

/** A crumb trail: the Tree button comes from the page; this is the `Estate / Shares / ...` path. */
export function SharesBreadcrumb({ trail }: { trail: readonly { label: string; to: string }[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {trail.map((crumb, i) => (
          <li key={crumb.to} className="flex items-center gap-1">
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            <Link
              to={crumb.to}
              className="mono text-[var(--fg-accent)] underline-offset-2 hover:underline"
            >
              {crumb.label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export type { InstanceShares };
export { bytesText, instanceAddress };
