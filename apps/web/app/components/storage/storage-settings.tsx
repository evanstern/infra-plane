// Settings, "Storage" (spec 060, FR-009): each storage instance with its adapter, last report and
// whether it answered, and each mount probe with the mounts it covers. Nothing is shown without
// storage: the section is absent, as the routes are.
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import {
  DetailList,
  RowDialog,
  SettingsRow,
  SettingsRows,
} from "~/components/settings/settings-row";
import { useReportSettingsSection } from "~/components/settings/settings-shell";
import { AddShareForm, RescanButton, ShareEntriesTable } from "~/components/storage/share-parts";
import {
  getInstanceShares,
  getStorageInstances,
  getStorageProbes,
  type InstanceShares,
  type MountProbeStatusView,
  type StorageInstanceView,
} from "~/lib/api";
import { COULD_NOT_BE_READ, storageState } from "~/lib/settings-states";
import { lastScannedText } from "~/lib/storage";
import { useNowMs } from "~/lib/use-now";

interface Loaded {
  instances: StorageInstanceView[];
  probes: MountProbeStatusView[];
  shares: InstanceShares[];
}

function lastRead(at: string | null, nowMs: number): string {
  if (at === null) return "never";
  return nowMs > 0 ? `${formatTime(at)} (${formatAgo(at, nowMs)})` : formatTime(at);
}

const yesNo = (ok: boolean, error: string | null): string =>
  ok ? "yes" : `no${error ? ` (${error})` : ""}`;

/** "Reachable, last report 2h 5m ago" / "Unreachable: the reason". */
export function reachState(
  ok: boolean,
  error: string | null,
  at: string | null,
  nowMs: number,
): string {
  const last =
    at === null
      ? "never reported"
      : `last report ${nowMs > 0 ? formatAgo(at, nowMs) : formatTime(at)}`;
  return ok ? `Reachable, ${last}.` : `Unreachable${error ? `: ${error}` : ""}, ${last}.`;
}

export function StorageSettings() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const nowMs = useNowMs();
  const [reload, setReload] = useState(0);
  const [details, setDetails] = useState<{ kind: "instance" | "probe"; name: string } | null>(null);
  const changed = useCallback(() => setReload((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reload` is the refresh trigger
  useEffect(() => {
    let cancelled = false;
    Promise.all([getStorageInstances(), getStorageProbes()])
      .then(async ([instances, probes]) => {
        const shares = await Promise.all(instances.map((i) => getInstanceShares(i.name)));
        return { instances, probes, shares: shares.flatMap((x) => (x ? [x] : [])) };
      })
      .then(
        (l) => {
          if (!cancelled) setLoaded(l);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useReportSettingsSection(failed ? COULD_NOT_BE_READ : loaded ? storageState(loaded) : null);
  if (failed) {
    return (
      <div>
        <p role="alert" className="text-sm text-destructive">
          The storage instances could not be read.
        </p>
      </div>
    );
  }
  if (loaded === null || (loaded.instances.length === 0 && loaded.probes.length === 0)) {
    return (
      <p className="text-sm text-muted-foreground">
        {loaded === null ? "Loading..." : "No storage instance or mount probe is configured."}
      </p>
    );
  }

  const detailInstance =
    details?.kind === "instance"
      ? (loaded.instances.find((i) => i.name === details.name) ?? null)
      : null;
  const detailProbe =
    details?.kind === "probe" ? (loaded.probes.find((p) => p.name === details.name) ?? null) : null;

  return (
    <div data-slot="storage-settings" className="space-y-6">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-medium">Instances</h3>
          <RescanButton instance={null} onDone={changed} />
        </div>
        <SettingsRows label="Storage instances">
          {loaded.instances.map((i) => (
            <SettingsRow
              key={i.name}
              name={i.name}
              mono
              state={reachState(i.reachable, i.error, i.lastReadAt, nowMs)}
              mark={i.reachable ? null : "fail"}
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Details of ${i.name}`}
                  onClick={() => setDetails({ kind: "instance", name: i.name })}
                >
                  Details
                </Button>
              }
            />
          ))}
        </SettingsRows>
      </section>
      <section className="space-y-3" data-slot="declared-shares">
        <h3 className="text-sm font-medium">Declared shares</h3>
        <p className="text-sm text-muted-foreground">
          A share you expect on an instance. One the read account cannot see is shown as not
          visible, with the reason.
        </p>
        {loaded.shares.map((g) => {
          const declared = g.entries.filter((e) => e.declared !== null);
          return declared.length === 0 ? null : (
            <div key={g.instance.name} className="space-y-1">
              <p className="mono text-sm">{g.instance.name}</p>
              <ShareEntriesTable
                instance={g.instance.name}
                entries={declared}
                onChanged={changed}
              />
            </div>
          );
        })}
        <AddShareForm
          instances={loaded.instances.map((i) => i.name)}
          instance={null}
          onAdded={changed}
        />
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Mount probes</h3>
        {loaded.probes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No mount probe is configured, so client mounts are not checked.
          </p>
        ) : (
          <SettingsRows label="Mount probes">
            {loaded.probes.map((p) => (
              <SettingsRow
                key={p.name}
                name={p.name}
                mono
                state={reachState(p.reachable, p.error, p.lastReadAt, nowMs)}
                mark={p.reachable ? null : "fail"}
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Details of ${p.name}`}
                    onClick={() => setDetails({ kind: "probe", name: p.name })}
                  >
                    Details
                  </Button>
                }
              />
            ))}
          </SettingsRows>
        )}
      </section>
      <RowDialog
        open={detailInstance !== null || detailProbe !== null}
        onClose={() => setDetails(null)}
        title={`Details of ${(detailInstance ?? detailProbe)?.name ?? ""}`}
      >
        {detailInstance ? (
          <>
            <DetailList
              items={[
                ["Adapter", detailInstance.kind],
                ["Last report", lastRead(detailInstance.lastReadAt, nowMs)],
                ["Reachable", yesNo(detailInstance.reachable, detailInstance.error)],
                ["Scan", lastScannedText(detailInstance.lastScanAt, nowMs)],
              ]}
            />
            <div>
              <RescanButton instance={detailInstance.name} onDone={changed} />
            </div>
          </>
        ) : detailProbe ? (
          <DetailList
            items={[
              ["Adapter", detailProbe.kind],
              ["Mounts", detailProbe.mounts],
              ["Remount", detailProbe.remount ? "can remount" : "read only"],
              ["Last read", lastRead(detailProbe.lastReadAt, nowMs)],
              ["Reachable", yesNo(detailProbe.reachable, detailProbe.error)],
            ]}
          />
        ) : null}
      </RowDialog>
    </div>
  );
}
