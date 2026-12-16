// Settings → Host access (spec 064 D7): how infra-plane logs in to each host. One line per host
// (name, a sentence, a mark, Test, Edit); its address, accounts with their sources, Disable and
// Reset are in Edit (spec 164 D2). Keys are shown by NAME only. Under the demo or without hygiene the
// section is read-only, with a note.
import type { HostAccessList, HostAccessTestResult, HostAccessView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import { useCallback, useEffect, useState } from "react";
import {
  disableHostAccess,
  enableHostAccess,
  getHostAccess,
  resetHostAccess,
  testHostAccess,
} from "~/lib/api";
import { hostRowSentence, overrideNames, testAllTally } from "~/lib/host-access";
import { COULD_NOT_BE_READ, hostAccessState } from "~/lib/settings-states";
import { HostAccessForm } from "./host-access-form";
import { DetailList, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

const SourceMark = ({ source }: { source: "file" | "app" | null }) =>
  source === null ? null : (
    <span className="ml-1 inline-block rounded border px-1 text-xs whitespace-nowrap text-muted-foreground">
      {source}
    </span>
  );

function account(
  a: { user: string | null; keyRef: { name: string } | null } | null | undefined,
  none: string,
) {
  return a ? `${a.user ?? "-"} (${a.keyRef?.name ?? "no key"})` : none;
}

/** What the host has now, with where each value comes from (the hosts file or the app). */
function HostSources({ host: h }: { host: HostAccessView }) {
  return (
    <DetailList
      items={[
        [
          "Address",
          <span key="a" className="mono">
            {h.address ? `${h.address}:${h.port}` : `-:${h.port}`}
            <SourceMark source={h.sources.address} />
          </span>,
        ],
        [
          "Hygiene account",
          <span key="h">
            {account(h.hygiene, "none")}
            <SourceMark source={h.sources.hygieneUser} />
          </span>,
        ],
        [
          "Patch account",
          <span key="p">
            {account(h.patch, "no patching")}
            <SourceMark source={h.sources.patchUser} />
          </span>,
        ],
        [
          "Drill account",
          <span key="d">
            {account(h.drill, "no archive drills")}
            <SourceMark source={h.sources.drillUser} />
          </span>,
        ],
        [
          "Runbook account",
          <span key="r">
            {account(h.runbook, "no host commands")}
            <SourceMark source={h.sources.runbookUser} />
          </span>,
        ],
      ]}
    />
  );
}

type Editing = { host: HostAccessView | null } | null;

export function HostAccessCard({
  list,
  csrf,
  onChanged,
}: {
  list: HostAccessList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [resetting, setResetting] = useState<HostAccessView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, HostAccessTestResult | string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [tally, setTally] = useState<string | null>(null);
  const writable = !list.readOnly;

  async function run(entity: string, action: () => Promise<unknown>) {
    setBusy(entity);
    setFailure(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setFailure(`${entity}: ${e instanceof Error ? e.message : "error"}`);
    } finally {
      setBusy(null);
    }
  }

  async function test(entity: string): Promise<boolean> {
    setBusy(entity);
    try {
      const r = await testHostAccess(entity, csrf);
      setResults((all) => ({ ...all, [entity]: r }));
      return r.result === "ok";
    } catch (e) {
      setResults((all) => ({ ...all, [entity]: e instanceof Error ? e.message : "error" }));
      return false;
    } finally {
      setBusy(null);
    }
  }

  // Test all: every enabled host, one after another (the adapter opens SSH sessions; no burst).
  async function testAll() {
    setTally(null);
    setTestingAll(true);
    let passed = 0;
    let failed = 0;
    for (const h of list.hosts.filter((x) => x.enabled)) {
      if (await test(h.entity)) passed += 1;
      else failed += 1;
    }
    setTestingAll(false);
    setTally(testAllTally(passed, failed));
  }

  useReportSettingsSection(hostAccessState(list, results));

  const note =
    list.mode === "fake"
      ? "Host access is read-only in demo mode"
      : list.mode === "none"
        ? "Host hygiene is not configured"
        : null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        How infra-plane logs in to each host. A key is named by the environment variable that holds
        it; the key itself is never stored here.
      </p>
      {note ? (
        <p role="note" className="text-sm">
          {note}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {list.hosts.length > 0 ? (
        <SettingsRows label="Hosts">
          {list.hosts.map((h) => {
            const { text, mark } = hostRowSentence(h, results[h.entity]);
            return (
              <SettingsRow
                key={h.entity}
                ariaLabel={h.entity}
                name={h.entity}
                mono
                state={text}
                mark={mark}
                actions={
                  writable ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void test(h.entity)}
                      >
                        Test
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => setEditing({ host: h })}
                      >
                        Edit
                      </Button>
                    </>
                  ) : null
                }
              />
            );
          })}
        </SettingsRows>
      ) : list.mode === "ssh" ? (
        <p className="text-sm text-muted-foreground">No host is set up yet.</p>
      ) : null}
      <p role="status" className="text-sm">
        {tally}
      </p>

      {writable ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => setEditing({ host: null })}>
            Add host
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={testingAll || busy !== null || !list.hosts.some((h) => h.enabled)}
            onClick={() => void testAll()}
          >
            Test all
          </Button>
        </div>
      ) : null}
      {list.hosts.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          A host's address, its four accounts and Reset are in Edit.
        </p>
      ) : null}

      <Dialog
        open={writable && editing !== null}
        onOpenChange={(o) => (o ? undefined : setEditing(null))}
      >
        <DialogContent
          title={editing?.host ? `Edit ${editing.host.entity}` : "Add host"}
          description="Host access settings"
          className="top-[6vh] max-h-[88vh]"
        >
          {writable && editing !== null ? (
            <div className="grid gap-4 overflow-y-auto p-4">
              <h3 className="text-lg font-semibold">
                {editing.host ? `Edit ${editing.host.entity}` : "Add host"}
              </h3>
              {editing.host ? <HostSources host={editing.host} /> : null}
              <HostAccessForm
                key={editing.host?.entity ?? "new"}
                initial={editing.host}
                csrf={csrf}
                onSaved={() => {
                  setEditing(null);
                  onChanged();
                }}
                onCancel={() => setEditing(null)}
                onReload={() => {
                  setEditing(null);
                  onChanged();
                }}
              />
              {editing.host ? (
                <div className="flex flex-wrap gap-2 border-t pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => {
                      const h = editing.host as HostAccessView;
                      setEditing(null);
                      void run(h.entity, () =>
                        h.enabled
                          ? disableHostAccess(h.entity, h.version, csrf)
                          : enableHostAccess(h.entity, h.version, csrf),
                      );
                    }}
                  >
                    {editing.host.enabled ? "Disable" : "Enable"}
                  </Button>
                  {editing.host.version !== null ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => {
                        const h = editing.host as HostAccessView;
                        setEditing(null);
                        setResetting(h);
                      }}
                    >
                      Reset
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={resetting !== null} onOpenChange={(o) => (o ? undefined : setResetting(null))}>
        <DialogContent
          title="Reset host access"
          description="Drop the app's settings for this host"
          className="top-[20vh] max-w-md"
        >
          {resetting ? (
            <div className="grid gap-4 p-4">
              <h2 className="text-lg font-semibold">
                {resetting.origin === "app" ? "Remove" : "Reset"} {resetting.entity}?
              </h2>
              <p className="text-sm">
                {resetting.origin === "app"
                  ? `${resetting.entity} exists only in the app, so it is removed: collection and patching stop for it.`
                  : `${resetting.entity} goes back to its values in the hosts file. The app drops ${
                      overrideNames(resetting.overrides).join(", ") || "its settings"
                    }.`}
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setResetting(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    const h = resetting;
                    setResetting(null);
                    void run(h.entity, () => resetHostAccess(h.entity, h.version, csrf));
                  }}
                >
                  {resetting.origin === "app" ? "Remove host" : "Reset to file values"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Loads the list and shows it; a failed load is said, not hidden. */
export function HostAccessSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<HostAccessList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getHostAccess().then(
      (l) => {
        setList(l);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  useReportSettingsSection(list === null && failed ? COULD_NOT_BE_READ : null);
  if (list === null) {
    return failed ? (
      <div>
        <p className="text-sm text-muted-foreground">Host access could not be loaded.</p>
      </div>
    ) : null;
  }
  return <HostAccessCard list={list} csrf={csrf} onChanged={load} />;
}
